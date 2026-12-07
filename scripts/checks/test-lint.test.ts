import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT, rewrite } from './test-lint/baseline.ts';
import { testLintConfig, testLintLocks } from './test-lint/index.ts';

import type { Baseline } from './test-lint/baseline.ts';

/** The ESLint of the test-lint blocks alone, over a list `baseline` that stands in for the file. */
const linter = (baseline: Baseline): ESLint =>
  new ESLint({
    cwd: REPO_ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
      ...testLintConfig(baseline),
      testLintLocks(eslintComments),
    ],
  });

/** The rules (without the plugin's prefix) that fire on `source` linted as the repo file `file`, against an empty list. */
const faults = async (file: string, source: string, baseline: Baseline = {}): Promise<string[]> => {
  const [result] = await linter(baseline).lintText(source, { filePath: `${REPO_ROOT}/${file}` });
  return (result?.messages ?? []).map((message) => message.ruleId?.replace('test-lint/', '') ?? '');
};

const WEB = 'apps/web/src/widgets/c-x/x.test.ts';
const CORE = 'packages/core/src/x/x.test.ts';
const IMPORT = "import { thing } from './x.ts';\n";
const wrap = (body: string, head = IMPORT): string =>
  `${head}import { expect, it } from 'vitest';\nit('x', () => {\n${body}\n});\n`;

const WORDS = 'Привіт';
const FIXTURES = {
  cyrillic: wrap(`expect(thing()).toBe('${WORDS}');`),
  latin: wrap("expect(thing()).toBe('hello');"),
  classes: wrap("expect(mount(thing).classes()).toContain('on');"),
  state: wrap("expect(mount(thing).attributes('aria-pressed')).toBe('true');"),
  mock: `import { vi } from 'vitest';\nvi.mock('./x.ts');\n${IMPORT}`,
  mockBuiltin: `import { vi } from 'vitest';\nvi.mock('node:fs');\n${IMPORT}`,
  noAssertion: wrap('thing();'),
  weak: wrap('expect(thing()).toBeDefined();\nexpect(() => thing()).not.toThrow();'),
  helper: `${IMPORT}import { it } from 'vitest';\nconst expectOk = () => undefined;\nit('x', () => {\n  expectOk(thing());\n});\n`,
  bigTable: wrap('', IMPORT).replace(
    "it('x'",
    `it.each([${Array.from({ length: 9 }, (_, row) => String(row)).join(', ')}])('x'`,
  ),
  smallTable: wrap('', IMPORT).replace("it('x'", "it.each([1, 2, 3])('x'"),
  noProduct: "import { expect, it } from 'vitest';\nit('x', () => {\n  expect(1).toBe(1);\n});\n",
};

describe('the test-lint rules', () => {
  it('refuses a class, markup or a snapshot of the screen in the SPA and the shell, not an accessible state', async () => {
    expect(await faults(WEB, FIXTURES.classes)).toEqual(['no-ui-markup']);
    expect(await faults(WEB, FIXTURES.state)).toEqual([]);
    expect(await faults(CORE, FIXTURES.classes)).toEqual([]);
  });

  it('refuses a Cyrillic literal in an assertion, outside the words package', async () => {
    expect(await faults(CORE, FIXTURES.cyrillic)).toEqual(['no-cyrillic-assertion']);
    expect(await faults(CORE, FIXTURES.latin)).toEqual([]);
    expect(await faults('packages/i18n/src/x.test.ts', FIXTURES.cyrillic)).toEqual([]);
  });

  it('refuses a mock of a module of ours, not of a builtin', async () => {
    expect(await faults(CORE, FIXTURES.mock)).toEqual(['no-mock-of-product']);
    expect(await faults(CORE, FIXTURES.mockBuiltin)).toEqual([]);
  });

  it('refuses a test with no assertion or only the weak matchers, not one asserting through a helper', async () => {
    expect(await faults(CORE, FIXTURES.noAssertion)).toEqual(['no-empty-test']);
    expect(await faults(CORE, FIXTURES.weak)).toEqual(['no-empty-test']);
    expect(await faults(CORE, FIXTURES.helper)).toEqual([]);
    expect(await faults(CORE, FIXTURES.latin)).toEqual([]);
  });

  it('refuses a table of more than eight rows', async () => {
    expect(await faults(CORE, FIXTURES.bigTable)).toContain('no-big-table');
    expect(await faults(CORE, FIXTURES.smallTable)).not.toContain('no-big-table');
  });

  it('refuses a test file that imports no module of ours', async () => {
    expect(await faults(CORE, FIXTURES.noProduct)).toEqual(['imports-product']);
    expect(await faults(CORE, FIXTURES.latin)).toEqual([]);
  });

  it('does not let a comment switch a rule off', async () => {
    const hidden = `// eslint-disable-next-line test-lint/no-cyrillic-assertion -- data\n${FIXTURES.cyrillic}`;
    const ids = await faults(CORE, hidden);
    expect(ids).toContain('@eslint-community/eslint-comments/no-restricted-disable');
  });
});

describe('the list of today’s faults', () => {
  const file = 'packages/core/src/x/x.test.ts';

  it('fails a file above its count, and a file that is not listed', async () => {
    expect(
      await faults(file, FIXTURES.cyrillic, { [file]: { 'no-cyrillic-assertion': 1 } }),
    ).toEqual([]);
    const two = wrap(`expect(thing()).toBe('${WORDS}');\nexpect(thing()).toBe('${WORDS}');`);
    expect(await faults(file, two, { [file]: { 'no-cyrillic-assertion': 1 } })).toEqual([
      'no-cyrillic-assertion',
      'no-cyrillic-assertion',
    ]);
    expect(
      await faults(file, FIXTURES.cyrillic, { 'other.test.ts': { 'no-big-table': 1 } }),
    ).toEqual(['no-cyrillic-assertion']);
  });

  it('passes a file below its count', async () => {
    expect(await faults(file, FIXTURES.latin, { [file]: { 'no-cyrillic-assertion': 2 } })).toEqual(
      [],
    );
  });

  it('is rewritten only downwards: lower counts are taken, a raised or new one is refused', () => {
    const old = {
      'a.test.ts': { 'no-big-table': 3, 'no-empty-test': 1 },
      'b.test.ts': { 'no-big-table': 2 },
    };
    expect(rewrite(old, { 'a.test.ts': { 'no-big-table': 1 } })).toEqual({
      next: { 'a.test.ts': { 'no-big-table': 1 } },
      refused: [],
      lowered: [
        'a.test.ts (no-big-table)',
        'a.test.ts (no-empty-test)',
        'b.test.ts (no-big-table)',
      ],
    });
    expect(
      rewrite(old, { 'a.test.ts': { 'no-big-table': 4 }, 'c.test.ts': { 'no-big-table': 1 } })
        .refused,
    ).toEqual(['a.test.ts (no-big-table)', 'c.test.ts (no-big-table)']);
  });
});
