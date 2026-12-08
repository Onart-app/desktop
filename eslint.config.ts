/**
 * The lint half of the gate. Loaded natively by
 * Node's type stripping: every eslint call passes `--flag unstable_native_nodejs_ts_config`.
 */
import { builtinModules } from 'node:module';

import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import checkFile from 'eslint-plugin-check-file';
import jsdoc from 'eslint-plugin-jsdoc';
import pluginVue from 'eslint-plugin-vue';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

import { ELEMENTS, POLICIES } from './eslint-boundaries.config.ts';
import { bareStringRules, templateFigureRules, webComponentRules } from './eslint-web.config.ts';
import { testLintConfig, testLintLocks } from './scripts/checks/test-lint/index.ts';
import { checkedScopes } from './scripts/checks/words-scope.ts';

import type { ESLint, Linter } from 'eslint';

// boundaries' .d.ts declares an ESM default export, but its CJS module.exports is the plugin
// itself: under `module: nodenext` tsc types the default import as the whole namespace.
const boundariesPlugin = boundaries as unknown as ESLint.Plugin;

const TS = ['**/*.ts', '**/*.mts', '**/*.cts'];
const TESTS = ['**/*.test.ts'];

/**
 * The SPA's files that hear the keyboard and may read the modifiers of a keydown: the pure key functions (`*-keys.ts`, skill add-shortcut),
 * the focus trap and the menu's own keyboard.
 */
const KEYBOARD_FILES = [
  'apps/web/src/**/*-keys.ts',
  'apps/web/src/shared/lib/focus.ts',
  'apps/web/src/shared/ui/c-menu/index.vue',
];

/** Packages that must stay free of Node I/O. */
const NO_IO = ['packages/core/**', 'adapters/**'];
const IO_MESSAGE = 'No I/O here: go through a port implemented in packages/infra.';
const CONTRACTS_MESSAGE = 'contracts and i18n run in the browser too: no Node builtins or globals.';
const GLOBALS_MESSAGE = 'No Node globals here: take what you need through a port or a parameter.';

/** Every spelling of a builtin: `fs`, `fs/promises`, `node:fs`, `node:fs/promises`; the bare ones are anchored so a folder called `http` is not one. */
const spellings = (names: readonly string[]): string[] =>
  names.flatMap((name) => [`/${name}`, `/${name}/*`, `node:${name}`, `node:${name}/*`]);

const IO_NAMES = [
  'child_process',
  'cluster',
  'dgram',
  'dns',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'net',
  'os',
  'process',
  'readline',
  'sqlite',
  'tls',
  'worker_threads',
];
const BUILTIN_NAMES = builtinModules.filter((name) => !name.startsWith('node:'));

/** Node globals no browser-safe or I/O-free code may touch. */
const NODE_GLOBALS = ['process', 'Buffer', '__dirname', '__filename', 'require', 'global'];
/** Network globals: core and adapters reach the network only through ports. */
const NETWORK_GLOBALS = ['fetch', 'WebSocket'];

/**
 * esquery selectors for what `no-restricted-imports` and `no-restricted-globals` miss: a
 * dynamic `import()` of a banned module (a string or a plain template literal, every
 * spelling) and `globalThis.<name>` / `globalThis['<name>']` of a banned global. esquery
 * regexes cannot hold a `/`, hence `\u002F`.
 */
const syntaxBans = (
  modules: readonly string[],
  globals: readonly string[],
  message: string,
): { selector: string; message: string }[] => {
  const names = modules.map((name) => name.replaceAll('/', String.raw`\u002F`)).join('|');
  const source = String.raw`/^(node:)?(${names})(\u002F.*)?$/`;
  const global = `/^(${globals.join('|')})$/`;
  return [
    `ImportExpression[source.type='Literal'][source.value=${source}]`,
    `ImportExpression[source.type='TemplateLiteral'][source.expressions.length=0][source.quasis.0.value.cooked=${source}]`,
    `MemberExpression[object.name='globalThis'][property.name=${global}]`,
    `MemberExpression[object.name='globalThis'][computed=true][property.value=${global}]`,
  ].map((selector) => ({ selector, message }));
};

/**
 * esquery selectors for a keyboard key compared with a literal: `event.key === 'Enter'` (either side), and a `switch`
 * on `event.code` / `event.key`. The object is named as a keyboard event (`event`, `e`, `ev`, `chord`), so an error's
 * `error.code === 'NOT_FOUND'` is not one of them.
 */
const keyLiteralBans = (): { selector: string; message: string }[] => {
  // a member read of a keyboard event's `code` or `key` at `path` (`left`, `right`, `discriminant`)
  const read = (path: string): string =>
    `[${path}.type='MemberExpression'][${path}.object.name=/^(event|e|ev|chord)$/][${path}.property.name=/^(code|key)$/]`;
  const message =
    'Read keys through `shortcutOf(event, handler)` of shared/lib/shortcuts.ts (skill add-shortcut)';
  return [
    `BinaryExpression[operator=/^[!=]==$/]${read('left')}[right.type='Literal']`,
    `BinaryExpression[operator=/^[!=]==$/]${read('right')}[left.type='Literal']`,
    `SwitchStatement${read('discriminant')}`,
  ].map((selector) => ({ selector, message }));
};

/**
 * esquery selector for a modifier of a press read off an event (`event.ctrlKey`, `move.shiftKey`): Ctrl, Cmd, Shift and Alt are the table's
 * (`shared/lib/shortcuts.ts`): a gesture is a row there and its helper reads the modifier; a keydown filter lives in a `*-keys.ts` file.
 */
const modifierBans = (): { selector: string; message: string }[] => [
  {
    selector: 'MemberExpression[property.name=/^(ctrlKey|metaKey|shiftKey|altKey)$/]',
    message:
      'A modifier of a press is read through the helpers of shared/lib/shortcuts.ts: add the gesture as a row of SHORTCUTS and call its helper (skill add-shortcut); a keydown filter belongs in a *-keys.ts file.',
  },
];

/**
 * esquery selectors for a length in `ch` written as a string (`'3ch'`, `` `${n}ch` ``) in the SPA's code: a way to hold room for a text that is
 * absent or shorter than its widest. A text takes its real width.
 */
const chLengthBans = (): { selector: string; message: string }[] => {
  const message =
    'A width in `ch` holds room for a text that is absent or shorter than its widest (ui-look): let the text take its real width and the line move.';
  return [
    `Literal[value=/^\\s*-?\\d*\\.?\\d+ch\\s*$/]`,
    // the unit after a `${}` stands alone in its quasi (`${n}ch`), a literal number before it (`3ch`) shares it
    `TemplateElement[value.cooked=/(^|\\d)ch(\\s|$)/]`,
  ].map((selector) => ({ selector, message }));
};

const DOC_CONTEXTS = ['TSInterfaceDeclaration', 'TSTypeAliasDeclaration'];

/**
 * The override that lints without the TypeScript project: a parser with no program, and off only the rules whose
 * meta says `requiresTypeChecking`. For tests that assert a rule needing no type information on a snippet
 * (scripts/testing/typeless-eslint.ts); this config does not use it.
 */
export const withoutTypeInformation: Linter.Config = tseslint.configs.disableTypeChecked;

export default defineConfig([
  globalIgnores([
    '**/node_modules/',
    '.cache/',
    'data/',
    'trash/',
    'coverage/',
    '.vitest/',
    '**/dist/',
    'engines/comfy/ComfyUI/',
    'engines/comfy/.venv/',
    'engines/comfy/python/',
    'engines/comfy/cache/',
    'engines/comfy/.uv-cache/',
    'engines/comfy/hf/',
  ]),
  {
    linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
  },

  // Typed lint over every TypeScript file; the root tsconfig includes them all.
  {
    files: TS,
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
    },
  },

  // The SPA's single-file components: Vue's error-prevention rules
  // (`essential`) plus typescript-eslint's rules that need no type information. Type-aware
  // rules are not run on `.vue`: TypeScript does not put `.vue` files in its program, so each
  // one costs a program of its own (measured 2026-10-17: ~2 s per file, 11 files ~ +22 s), and
  // vue-tsc already type-checks every script. Formatting is Prettier's.
  {
    files: ['apps/web/**/*.vue'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strict,
      tseslint.configs.stylistic,
      pluginVue.configs['flat/essential'],
    ],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      // TypeScript (vue-tsc) reports undefined names; typescript-eslint's FAQ turns this off too.
      'no-undef': 'off',
      'vue/block-order': ['error', { order: ['script', 'template', 'style'] }],
      'vue/no-v-html': 'error',
    },
  },
  ...webComponentRules,
  ...templateFigureRules,
  ...bareStringRules(checkedScopes()),

  // A wait in tests never counts milliseconds of wall clock: `vi.waitFor`, `vi.waitUntil` and `expect.poll` give up after 1000 ms, which a
  // loaded machine spends on one render. In the SPA `until` (testing/until.ts) is the one wait; it counts turns and advances
  // fake timers. Elsewhere a fake clock, a hold or an event says it; across a real process or socket `waitFor` of
  // `@onart/contracts/testing` polls under the test timeout.
  {
    files: ['apps/web/src/**/*.{ts,vue}'],
    ignores: ['apps/web/src/testing/until.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'vi',
          property: 'waitFor',
          message: 'use until from testing/until.ts: waits count turns, not milliseconds',
        },
        {
          object: 'vi',
          property: 'waitUntil',
          message: 'use until from testing/until.ts: waits count turns, not milliseconds',
        },
        {
          object: 'expect',
          property: 'poll',
          message: 'use until from testing/until.ts: waits count turns, not milliseconds',
        },
      ],
    },
  },
  {
    files: TS,
    ignores: ['apps/web/src/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'vi',
          property: 'waitFor',
          message:
            'wait on a fake, a hold or an event; across a real process or socket use waitFor from @onart/contracts/testing',
        },
        {
          object: 'vi',
          property: 'waitUntil',
          message:
            'wait on a fake, a hold or an event; across a real process or socket use waitFor from @onart/contracts/testing',
        },
        {
          object: 'expect',
          property: 'poll',
          message:
            'wait on a fake, a hold or an event; across a real process or socket use waitFor from @onart/contracts/testing',
        },
      ],
    },
  },

  // A keyboard key is read through the shortcuts table (`shortcutOf`, shared/lib/shortcuts.ts) or, for a control's standard
  // keys, through the named predicates of shared/lib/control-keys.ts; a literal compared with `event.key` / `event.code`
  // (or a `switch` on it) is refused everywhere in the SPA but those two modules and the tests (skill add-shortcut); the
  // same block refuses a string length in `ch`.
  // The same block refuses a modifier read off an event (Ctrl, Cmd, Shift, Alt) outside the table's helpers and the files that hear the keyboard.
  // The files that do (`KEYBOARD_FILES`) get the second block, which keeps the other bans: a later block replaces an earlier one, so the two
  // blocks together are the only `no-restricted-syntax` over the SPA's sources.
  {
    files: ['apps/web/src/**/*.{ts,vue}'],
    ignores: [
      ...TESTS,
      'apps/web/src/shared/lib/shortcuts.ts',
      'apps/web/src/shared/lib/control-keys.ts',
      ...KEYBOARD_FILES,
    ],
    rules: {
      'no-restricted-syntax': ['error', ...keyLiteralBans(), ...chLengthBans(), ...modifierBans()],
    },
  },
  {
    files: KEYBOARD_FILES,
    ignores: [
      ...TESTS,
      'apps/web/src/shared/lib/shortcuts.ts',
      'apps/web/src/shared/lib/control-keys.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...keyLiteralBans(), ...chLengthBans()],
    },
  },

  // Layers. The resolver makes `@onart/*` imports local, so they are checked. An app's own vitest config is the
  // test tooling's, no layer: a split project's config imports the root config's `splitByWorker`.
  {
    files: ['packages/**/*.ts', 'apps/**/*.ts', 'apps/**/*.vue', 'adapters/**/*.ts'],
    ignores: ['apps/*/vitest.config.ts', 'packages/*/vitest.config.ts'],
    plugins: { boundaries: boundariesPlugin },
    settings: {
      'import/resolver': { typescript: { project: './tsconfig.json' } },
      'boundaries/root-path': import.meta.dirname,
      'boundaries/elements': ELEMENTS,
    },
    rules: {
      // checkUnknownLocals: an import of a local file that matches no element (scripts/,
      // a config file) is refused instead of ignored.
      'boundaries/dependencies': [
        'error',
        { default: 'disallow', checkUnknownLocals: true, policies: POLICIES },
      ],
    },
  },

  // No I/O in core and adapters: they go through ports implemented in packages/infra.
  {
    files: NO_IO,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: spellings(IO_NAMES), message: IO_MESSAGE }] },
      ],
      'no-restricted-globals': [
        'error',
        ...NODE_GLOBALS.map((name) => ({ name, message: GLOBALS_MESSAGE })),
        ...NETWORK_GLOBALS.map((name) => ({ name, message: IO_MESSAGE })),
      ],
      'no-restricted-syntax': [
        'error',
        ...syntaxBans(IO_NAMES, [...NODE_GLOBALS, ...NETWORK_GLOBALS], IO_MESSAGE),
      ],
    },
  },
  // contracts is the shared language of server, CLI and browser, and i18n (the words) is read by the SPA: no Node at all.
  {
    files: ['packages/contracts/**', 'packages/i18n/src/**'],
    ignores: ['packages/i18n/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: spellings(BUILTIN_NAMES), message: CONTRACTS_MESSAGE }] },
      ],
      'no-restricted-globals': [
        'error',
        ...NODE_GLOBALS.map((name) => ({ name, message: GLOBALS_MESSAGE })),
      ],
      'no-restricted-syntax': [
        'error',
        ...syntaxBans(BUILTIN_NAMES, NODE_GLOBALS, CONTRACTS_MESSAGE),
      ],
    },
  },

  // Importing `electron` in plain Node downloads its ~130 MB binary to C:.
  // Only the shell depends on it, so the ban is the shell's: a block over every file would replace
  // the layer bans above (a later `no-restricted-imports` overrides an earlier one, not merges).
  {
    files: ['apps/shell/**/*.ts'],
    ignores: ['apps/shell/src/{main,electron-ports,electron-agent,preload}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'electron', message: 'Only the shell entry files import electron.' }] },
      ],
    },
  },

  // Size and complexity caps.
  {
    files: TS,
    rules: {
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
      complexity: ['error', 12],
      'max-depth': ['error', 4],
      'max-params': ['error', 4],
    },
  },
  // A test file is one long describe(); the other caps still hold.
  { files: TESTS, rules: { 'max-lines-per-function': 'off' } },

  // The kinds of test the rule file forbids, each held against the list of today's faults (scripts/checks/test-lint.ts). Rules of their
  // own, not a `no-restricted-syntax` block: a later block of that rule would replace the I/O bans of core's and contracts' tests.
  ...testLintConfig(),
  testLintLocks(eslintComments),

  // Every disable names its reason.
  {
    files: TS,
    plugins: { '@eslint-community/eslint-comments': eslintComments },
    rules: {
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
      '@eslint-community/eslint-comments/disable-enable-pair': ['error', { allowWholeFile: true }],
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      '@eslint-community/eslint-comments/no-aggregating-enable': 'error',
      '@eslint-community/eslint-comments/no-duplicate-disable': 'error',
      '@eslint-community/eslint-comments/no-unused-enable': 'error',
    },
  },

  // TSDoc on the exported API.
  {
    files: TS,
    ignores: TESTS,
    plugins: { jsdoc },
    settings: { jsdoc: { mode: 'typescript' } },
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: {
            FunctionDeclaration: true,
            ClassDeclaration: true,
            ArrowFunctionExpression: true,
            FunctionExpression: true,
            MethodDefinition: false,
          },
          contexts: DOC_CONTEXTS,
        },
      ],
      'jsdoc/require-description': [
        'error',
        {
          contexts: [
            'FunctionDeclaration',
            'ClassDeclaration',
            'ArrowFunctionExpression',
            'FunctionExpression',
            ...DOC_CONTEXTS,
          ],
        },
      ],
    },
  },

  // File and folder names: kebab-case; a Vue component is `<c-name>/index.vue`,
  // the folder carries its name.
  {
    files: [...TS, '**/*.vue'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { '**/*.{ts,mts,cts}': 'KEBAB_CASE', '**/*.vue': 'KEBAB_CASE' },
        { ignoreMiddleExtensions: true },
      ],
      'check-file/folder-naming-convention': ['error', { '**/': 'KEBAB_CASE' }],
    },
  },
]);
