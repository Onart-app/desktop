import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  BAR_PARTS_KEPT,
  BAR_TOKENS,
  LEAST_WINDOW_WIDTH,
  TIGHT_BELOW,
  barContent,
} from './least-width.ts';

/** A file of the SPA, read as text: the window's least width stands on what the SPA's top bar is made of. */
const web = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../../web/src/${path}`, import.meta.url)), 'utf8');

const tokens = web('app/styles/variables.sass');
const bar = web('widgets/c-top-bar/index.vue');

/** The px of `name: 12px` in `table` (the whole token file, or one line of it); a use of a control step is that step's. */
function pixels(name: string, table = tokens): number {
  const key = name.replace('.', '\\.');
  const found = new RegExp(`[(, ]${key}: (\\d*\\.?\\d+)px`).exec(table);
  if (found?.[1] !== undefined) return Number(found[1]);
  const step = new RegExp(`[(, ]${key}: map\\.get\\(\\$sizes-controls, ([\\w-]+)\\)`).exec(table);
  if (step?.[1] === undefined) throw new Error(`token ${name} is not in variables.sass`);
  return pixels(step[1], table);
}

const spaceLine = tokens.split('\n').find((line) => line.startsWith('$space:')) ?? '';

/** The bar's template: the part names of its `c-top-bar__<name>` classes. */
function templateParts(): string[] {
  const template = bar.slice(bar.indexOf('<template>'), bar.indexOf('</template>'));
  return [
    ...new Set([...template.matchAll(/c-top-bar__([a-z]+)/g)].map((match) => match[1] ?? '')),
  ];
}

describe("the studio window's least width", () => {
  it("stands on the SPA's own sizes", () => {
    for (const [name, px] of Object.entries(BAR_TOKENS)) {
      const token = /^space-(.+)$/.exec(name);
      const step = token?.[1];
      expect(px, name).toBe(step === undefined ? pixels(name) : pixels(step, spaceLine));
    }
    expect(web('shared/ui/c-onart-mark/master-paths.ts')).toContain("'0 0 112 36'");
  });

  it('knows every part the bar holds, so a new part cannot outgrow it unseen', () => {
    // `name` and `word` are inside the title (its hidden text and its mark), not parts of the row; `more` is the phone layout's menu button
    const known: readonly string[] = [...BAR_PARTS_KEPT, 'more', 'name', 'word'];
    expect(templateParts().filter((part) => !known.includes(part))).toEqual([]);
  });

  it('holds the narrowest bar with room after the logo', () => {
    expect(LEAST_WINDOW_WIDTH).toBeGreaterThan(barContent(true));
    // the bar's own tight gaps are on at the least width, whatever the window's padding
    expect(LEAST_WINDOW_WIDTH - 2 * BAR_TOKENS['space-4']).toBeLessThanOrEqual(TIGHT_BELOW);
  });

  it('lets the bar drop its tight gaps only where the usual ones fit', () => {
    expect(bar).toContain(`@container bar (max-width: ${String(TIGHT_BELOW)}px)`);
    // from the first width past the rule the usual gaps fit: the window buttons are never pushed out
    expect(TIGHT_BELOW + 1 + 2 * BAR_TOKENS['space-4']).toBeGreaterThanOrEqual(barContent(false));
  });
});
