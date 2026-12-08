/**
 * The SPA's component rules for `eslint.config.ts`:
 * the file-name convention of single-file components, no inline styles and the one place that
 * may import the icon library.
 */
import { figuresPlugin } from './scripts/checks/no-template-arithmetic.ts';

import type { Scope } from './scripts/checks/words-scope.ts';
import type { Linter } from 'eslint';

/**
 * What a template may say without a word of the translation tree: the product's own terms, the units and the numbers. Strings
 * are removed wherever they stand in a text; the rest of the rule's default list is the punctuation.
 */
const BARE_TERMS = [
  'Onart',
  'LoRA',
  'VRAM',
  'RAM',
  'GGUF',
  'Hugging Face',
  'GB',
  'MB',
  'KB',
  'px',
  // the rule's own default punctuation, kept because a list given replaces the default
  ...['(', ')', ',', '.', '&', '+', '-', '=', '*', '/', '#', '%', '!', '?', ':', '[', ']'],
  ...['{', '}', '<', '>', '·', '•', '‐', '–', '—', '−', '|'],
  // digits: a count or a size drawn beside its unit
  '/\\d+/',
];

/**
 * The template rule: `vue/no-bare-strings-in-template` (a text typed into a template, in Latin or any script, that is not a term
 * above) on the components of the guard's scope (`scripts/checks/words-scope.ts`), the developer showcase `pages/p-kit` excepted as in the guard. The words
 * guard refuses Cyrillic everywhere; this catches the Latin text it cannot see. A file scope that is not a component adds nothing.
 */
export function bareStringRules(scopes: readonly Scope[]): Linter.Config[] {
  const files = scopes.flatMap((scope) => {
    if (!scope.path.startsWith('apps/web/')) {
      return [];
    }
    return scope.kind === 'folder'
      ? [`${scope.path}/**/*.vue`]
      : scope.path.endsWith('.vue')
        ? [scope.path]
        : [];
  });
  return files.length === 0
    ? []
    : [
        {
          files,
          ignores: ['apps/web/src/pages/p-kit/**'],
          rules: { 'vue/no-bare-strings-in-template': ['error', { allowlist: BARE_TERMS }] },
        },
      ];
}

export const webComponentRules: Linter.Config[] = [
  // Every component is `c-<name>/index.vue` (pages `p-<name>/index.vue`): the file
  // is always called index, the folder carries the multi-word name, so the file-name rule is off.
  {
    files: ['apps/web/**/*.vue'],
    rules: {
      'vue/multi-word-component-names': 'off',
      // No `style` attribute and no `:style` binding, except an object of CSS custom properties
      // (`:style="{ '--tile-w': w + 'px' }"`) whose rule lives in the component's style block.
      'vue/no-restricted-syntax': [
        'error',
        {
          selector: "VAttribute[directive=false][key.name='style']",
          message: 'No inline styles: a class in the component style block.',
        },
        {
          selector:
            "VAttribute[directive=true][key.argument.name='style'] > VExpressionContainer > :not(ObjectExpression)",
          message: ":style takes an object of CSS custom properties only ({ '--name': value }).",
        },
        {
          selector:
            "VAttribute[directive=true][key.argument.name='style'] > VExpressionContainer > ObjectExpression > Property:not([key.type='Literal'][key.value=/^--/])",
          message: ':style may set CSS custom properties only: the key must start with `--`.',
        },
      ],
    },
  },
  // The icons' data (the Material outlines, our own drawings) is read in one place: the icons folder. Everyone else
  // asks for an icon by its semantic name through `c-icon`.
  {
    files: ['apps/web/src/**/*.{ts,vue}'],
    ignores: ['apps/web/src/shared/ui/icons/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/icons/glyphs.ts', '**/icons/own-icons.ts'],
              message:
                'Icons come from shared/ui/icons by semantic name; only that folder reads the glyph table and the own drawings.',
            },
          ],
        },
      ],
    },
  },
];

/**
 * A component's template only shows its figures: no arithmetic, `Math.*`, `.toFixed`, `.reduce`, `Number()` or `parseInt()` in it
 * (`scripts/checks/no-template-arithmetic.ts`); the way out is a view function, never an inline switch-off. The developer showcase
 * `pages/p-kit` is outside it.
 */
export const templateFigureRules: Linter.Config[] = [
  {
    files: ['apps/web/**/*.vue'],
    ignores: ['apps/web/src/pages/p-kit/**'],
    plugins: { figures: figuresPlugin },
    linterOptions: { noInlineConfig: true },
    rules: { 'figures/no-template-arithmetic': 'error' },
  },
];
