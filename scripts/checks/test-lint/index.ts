/**
 * The lint of the forbidden test kinds, as ESLint configuration blocks for `eslint.config.ts`: rules of their own (a plugin, no
 * `no-restricted-syntax`, so no later block replaces what the tests of core and contracts are banned from), each held against the
 * list of today's faults (`test-lint-baseline.json`). No comment in a test switches them off: disabling one is itself refused.
 * Light on purpose (no TypeScript program, no plugin of its own to load): the ESLint config loads it.
 */
import { RULES } from './rules.ts';

import type { Baseline } from './baseline.ts';
import type { ESLint, Linter } from 'eslint';

const TESTS = ['**/*.test.ts'];
const NAMESPACE = 'test-lint';
const MARKUP_FILES = ['apps/web/**/*.test.ts', 'apps/shell/**/*.test.ts'];

const plugin: ESLint.Plugin = { meta: { name: 'onart-test-lint' }, rules: RULES };

/** The severity and option of one rule: `baseline` (when given) stands in for the list file. */
const entry = (baseline: Baseline | undefined): Linter.RuleEntry =>
  baseline === undefined ? 'error' : ['error', { baseline }];

/** The rule names of this plugin as they are set in a configuration. */
const named = (...names: string[]): string[] => names.map((name) => `${NAMESPACE}/${name}`);

/**
 * The blocks that lint the test files for the kinds the rule file forbids. `baseline` replaces the list file (the rules' own
 * tests; `{}` makes every fault count, which is how the guard counts today's).
 */
export const testLintConfig = (baseline?: Baseline): Linter.Config[] => {
  const rules = (names: string[]): Linter.RulesRecord =>
    Object.fromEntries(named(...names).map((name) => [name, entry(baseline)]));
  return [
    {
      files: TESTS,
      plugins: { [NAMESPACE]: plugin },
      rules: rules(['no-mock-of-product', 'no-empty-test', 'no-big-table', 'imports-product']),
    },
    {
      files: MARKUP_FILES,
      plugins: { [NAMESPACE]: plugin },
      rules: rules(['no-ui-markup']),
    },
    {
      files: TESTS,
      ignores: ['packages/i18n/**'],
      plugins: { [NAMESPACE]: plugin },
      rules: rules(['no-cyrillic-assertion']),
    },
  ];
};

/**
 * The block that makes the rules above unswitchable: in a test file a comment that disables a `test-lint` rule, or sets any rule
 * inline, is itself a fault. `comments` is `@eslint-community/eslint-plugin-eslint-comments`, which the caller already loads.
 */
export const testLintLocks = (comments: ESLint.Plugin): Linter.Config => ({
  files: TESTS,
  plugins: { '@eslint-community/eslint-comments': comments },
  rules: {
    '@eslint-community/eslint-comments/no-restricted-disable': ['error', `${NAMESPACE}/*`],
    '@eslint-community/eslint-comments/no-use': [
      'error',
      {
        allow: [
          'eslint-disable',
          'eslint-disable-line',
          'eslint-disable-next-line',
          'eslint-enable',
        ],
      },
    ],
  },
});
