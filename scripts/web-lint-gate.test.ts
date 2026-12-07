import { join } from 'node:path';

import stylelint from 'stylelint';
import { beforeAll, describe, expect, it } from 'vitest';

import { createTypelessEslint, ROOT, ruleIdsOn } from './testing/typeless-eslint.ts';

/** The rules that fire on a `<style lang="sass">` block written as a component of the SPA. */
async function styleProblems(block: string): Promise<string[]> {
  const code = `<template><div class="c-x" /></template>\n<style lang="sass" scoped>\n${block}\n</style>\n`;
  const result = await stylelint.lint({
    code,
    codeFilename: join(ROOT, 'apps/web/src/shared/ui/c-x/index.vue'),
    configFile: join(ROOT, 'stylelint.config.js'),
  });
  return result.results.flatMap((one) => one.warnings.map((warning) => warning.rule));
}

describe('stylelint gate (tokens only, BEM, flat nesting)', () => {
  it('accepts a component built from tokens and mixins', async () => {
    const block = [
      '.c-x',
      '  +text(label)',
      '  padding: space(2) space(3)',
      '  background: level(2)',
      '  border-radius: radius(sm)',
      '  z-index: z(menu)',
      '  box-shadow: shadow(2)',
      '  width: 100%',
      '  &:hover',
      '    background: state(hover)',
      '.c-x__item',
      '  color: text-ink(2)',
      '.c-x_on .c-x__item',
      '  color: text-ink(1)',
    ].join('\n');
    expect(await styleProblems(block)).toEqual([]);
  });

  it.each([
    ['a raw colour', '.c-x\n  color: #fff', 'scale-unlimited/declaration-strict-value'],
    ['a non-BEM class', '.cx-Item\n  color: ink(primary)', 'selector-class-pattern'],
    ['a tag selector', '.c-x\n  span\n    color: ink(primary)', 'selector-max-type'],
    ['a cascade of three classes', '.c-x .c-y .c-z\n  color: ink(primary)', 'selector-max-class'],
    ['an &__ element', '.c-x\n  &__item\n    color: ink(primary)', 'selector-disallowed-list'],
    ['!important', '.c-x\n  color: ink(primary) !important', 'declaration-no-important'],
  ])('refuses %s', async (_name, block, rule) => {
    expect(await styleProblems(block)).toContain(rule);
  });
});

/** The ratchet's verdict on a widget file `path` styled with `block`, against a baseline given by the test: the rules that fire. */
async function ratchetProblems(
  path: string,
  block: string,
  baseline: Record<string, number>,
): Promise<string[]> {
  const config = await stylelint.resolveConfig(join(ROOT, path), {
    configFile: join(ROOT, 'stylelint.config.js'),
  });
  const result = await stylelint.lint({
    code: `<template><div class="c-x" /></template>
<style lang="sass" scoped>
${block}
</style>
`,
    codeFilename: join(ROOT, path),
    config: { ...config, rules: { 'onart/spacing-ratchet': [true, { baseline }] } },
  });
  return result.results.flatMap((one) => one.warnings.map((warning) => warning.rule));
}

describe('the spacing ratchet (a widget sets no padding, margin or inset of its own)', () => {
  const widget = 'apps/web/src/widgets/c-x/index.vue';
  const two = '.c-x\n  padding: space(2)\n.c-x__a\n  margin-top: space(1)';

  it('refuses a widget that is not in the baseline and one above its count', async () => {
    expect(await ratchetProblems(widget, two, {})).toEqual(['onart/spacing-ratchet']);
    expect(await ratchetProblems(widget, two, { [widget]: 1 })).toEqual(['onart/spacing-ratchet']);
  });

  it('passes a widget at or below its count, and says nothing for a count of zero', async () => {
    expect(await ratchetProblems(widget, two, { [widget]: 2 })).toEqual([]);
    expect(await ratchetProblems(widget, two, { [widget]: 5 })).toEqual([]);
    expect(await ratchetProblems(widget, '.c-x\n  display: flex', {})).toEqual([]);
  });

  it('counts a declaration inside a mixin block and leaves resets and the shared layer alone', async () => {
    const nested = '.c-x\n  +container-below(tile, tile-tiny)\n    padding-inline: space(1)';
    expect(await ratchetProblems(widget, nested, {})).toEqual(['onart/spacing-ratchet']);
    expect(
      await ratchetProblems(widget, '.c-x\n  padding: 0\n  margin: 0 0\n  inset: unset', {}),
    ).toEqual([]);
    expect(await ratchetProblems('apps/web/src/shared/ui/c-x/index.vue', two, {})).toEqual([]);
  });
});

/** One ESLint for the file: it loads the config once. The component rules need no type information (testing/typeless-eslint.ts). */
const eslint = createTypelessEslint();

/** The rules that fire on a component of the SPA, as written by `filePath`. */
const componentProblems = (filePath: string, source: string): Promise<string[]> =>
  ruleIdsOn(eslint, filePath, source);

const COMPONENT = (template: string, script = ''): string =>
  `<script setup lang="ts">\n${script}\n</script>\n<template>${template}</template>\n`;

describe('eslint gate for the SPA (no inline styles, one icon import)', () => {
  // Loading the config and its plugins cold is set-up, not a behaviour under test: done once, before the first case.
  beforeAll(async () => {
    await eslint.calculateConfigForFile(join(ROOT, 'apps/web/src/shared/ui/c-x/index.vue'));
  });

  it('refuses a style attribute and a :style that is not custom properties', async () => {
    const path = 'apps/web/src/shared/ui/c-x/index.vue';
    expect(await componentProblems(path, COMPONENT('<div style="color: red" />'))).toContain(
      'vue/no-restricted-syntax',
    );
    expect(
      await componentProblems(path, COMPONENT('<div :style="{ color: \'red\' }" />')),
    ).toContain('vue/no-restricted-syntax');
    expect(await componentProblems(path, COMPONENT('<div :style="\'color: red\'" />'))).toContain(
      'vue/no-restricted-syntax',
    );
  });

  it('accepts a :style that sets custom properties only', async () => {
    const source = COMPONENT("<div :style=\"{ '--tile-w': w + 'px' }\" />", 'const w = 1;');
    expect(await componentProblems('apps/web/src/shared/ui/c-x/index.vue', source)).toEqual([]);
  });

  it('refuses the icon data outside shared/ui/icons and allows it inside', async () => {
    const script = "import { GLYPHS } from '../../shared/ui/icons/glyphs.ts';\nvoid GLYPHS;";
    expect(
      await componentProblems('apps/web/src/pages/p-x/index.vue', COMPONENT('<div />', script)),
    ).toContain('no-restricted-imports');
    expect(
      await componentProblems(
        'apps/web/src/shared/ui/icons/c-x/index.vue',
        COMPONENT('<div />', script),
      ),
    ).not.toContain('no-restricted-imports');
  });
});

describe('the widths of the SPA (a text takes its real width)', () => {
  const path = 'apps/web/src/shared/ui/c-x/c-x.ts';

  it.each([
    ['a string of a length in ch', "export const WIDTH = '3ch';"],
    ['a template of a length in ch', 'export const widthOf = (n: number) => `${String(n)}ch`;'],
  ])('refuses %s', async (_name, source) => {
    expect(await componentProblems(path, source)).toContain('no-restricted-syntax');
  });

  it('accepts a word that merely ends in ch', async () => {
    expect(await componentProblems(path, "export const WORD = 'search';")).not.toContain(
      'no-restricted-syntax',
    );
  });
});

describe('the key reads of the SPA (skill add-shortcut)', () => {
  // a keyboard key is read through the table or the control keys, never compared with a literal
  const path = 'apps/web/src/features/x/keys.ts';
  const KEY_BAN = 'no-restricted-syntax';

  it('refuses a keyboard key compared with a literal, on either side, and a switch on one', async () => {
    expect(
      await componentProblems(
        path,
        "export const isS = (event: KeyboardEvent) => event.code === 'KeyS';",
      ),
    ).toContain(KEY_BAN);
    expect(
      await componentProblems(
        path,
        "export const isS = (event: KeyboardEvent) => 'KeyS' !== event.code;",
      ),
    ).toContain(KEY_BAN);
    expect(
      await componentProblems(
        path,
        "export const f = (e: KeyboardEvent) => { switch (e.key) { case 'a': return 1; default: return 0; } };",
      ),
    ).toContain(KEY_BAN);
  });

  it('accepts an error code compared with a literal', async () => {
    expect(
      await componentProblems(
        path,
        "export const f = (error: { code: string }) => error.code === 'NOT_FOUND';",
      ),
    ).not.toContain(KEY_BAN);
  });

  it('leaves the table and the control keys to read the literals', async () => {
    const source = "export const isS = (event: KeyboardEvent) => event.code === 'KeyS';";
    expect(await componentProblems('apps/web/src/shared/lib/shortcuts.ts', source)).not.toContain(
      KEY_BAN,
    );
    expect(
      await componentProblems('apps/web/src/shared/lib/control-keys.ts', source),
    ).not.toContain(KEY_BAN);
  });

  it('keeps the existing bans: vi.waitFor is still refused in the SPA', async () => {
    expect(
      await componentProblems(
        path,
        "import { vi } from 'vitest';\nvoid vi.waitFor(() => undefined);",
      ),
    ).toContain('no-restricted-properties');
  });
});

describe('the modifier reads of the SPA (skill add-shortcut)', () => {
  // Ctrl, Cmd, Shift and Alt of a press are read through the table's helpers; only the files that hear the keyboard read them
  const ban = 'no-restricted-syntax';
  const read = 'export const f = (event: MouseEvent) => event.ctrlKey || event.shiftKey;';

  it('refuses a widget, a feature and a shared control that read a modifier off an event', async () => {
    expect(await componentProblems('apps/web/src/widgets/c-x/pick.ts', read)).toContain(ban);
    expect(await componentProblems('apps/web/src/features/x/pick.ts', read)).toContain(ban);
    expect(
      await componentProblems(
        'apps/web/src/shared/ui/c-x/index.vue',
        COMPONENT('<div />', 'const f = (event: WheelEvent) => event.altKey;'),
      ),
    ).toContain(ban);
  });

  it('leaves the table, its gesture helpers and the pure key functions to read them', async () => {
    for (const path of [
      'apps/web/src/shared/lib/shortcuts.ts',
      'apps/web/src/shared/lib/gesture-keys.ts',
      'apps/web/src/widgets/c-x/x-keys.ts',
    ]) {
      expect(await componentProblems(path, read), path).not.toContain(ban);
    }
  });

  it('keeps the key-literal ban on the files that may read modifiers', async () => {
    const literal = "export const f = (event: KeyboardEvent) => event.code === 'KeyS';";
    expect(await componentProblems('apps/web/src/widgets/c-x/x-keys.ts', literal)).toContain(ban);
  });
});
