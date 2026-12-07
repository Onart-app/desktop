/**
 * The style half of the gate: stylelint over
 * the `<style lang="sass">` blocks of `apps/web` components and its `.sass` files
 * (postcss-html + postcss-sass). Tokens only: a raw colour, size, radius, shadow, duration or
 * z-index outside `variables.sass` fails. Never run with `--fix`: postcss-sass drops keyframes
 * and `url()`; keyframes live in `animations.sass`.
 */

/** A value that is a keyword or comes from the tokens: our functions, `var()`, `env()`. */
const ALLOWED_VALUES = [
  '/^(0|auto|none|inherit|initial|unset|transparent|currentcolor|canvastext|normal|100%|50%|-1|1|max-content|min-content|fit-content)$/i',
  String.raw`/^-?\(?(level|line|surface|ramp|overlay|text-ink|placeholder-ink|icon-ink|state|state-dark|accent|on-light|signal|scrim|exception|shade|space|size|radius|fs|fw|lh|vh|safe-bottom|row-h|stage-foot|foot-inset|overhang|workspace-tone|shadow|ring|glass-ring|dur|ease|z|var|env)\(/`,
];

/** The declarations whose values must come from the tokens. */
const TOKEN_PROPERTIES = [
  '/^(color|background|background-color|border-color|outline-color|fill|stroke|caret-color|box-shadow|text-shadow)$/',
  '/^(z-index|font-size|font-weight|line-height|font-family|border-radius)$/',
  '/^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left|inline|block))?$/',
  '/^(width|height|min-width|min-height|max-width|max-height|top|right|bottom|left|inset)$/',
  '/^(transition-duration|animation-duration|outline-offset|stroke-width)$/',
];

export default {
  plugins: ['stylelint-declaration-strict-value', './scripts/checks/spacing-ratchet.ts'],
  overrides: [
    { files: ['apps/web/**/*.vue'], customSyntax: 'postcss-html' },
    { files: ['apps/web/**/*.sass'], customSyntax: 'postcss-sass' },
    // The global reset is the one place that styles bare tags; the token rules still apply.
    {
      files: ['apps/web/src/app/styles/general.sass'],
      rules: {
        'selector-max-type': null,
        'selector-max-universal': null,
        'selector-class-pattern': null,
        'selector-max-id': null,
        'declaration-no-important': null,
      },
    },
    // The token tables and the mixin library hold the literals and the Sass-only constructs.
    {
      files: ['apps/web/src/app/styles/variables.sass', 'apps/web/src/app/styles/fonts.sass'],
      rules: { 'scale-unlimited/declaration-strict-value': null },
    },
  ],
  rules: {
    // BEM: block `c-block` (or page `p-block`), element `__element`, modifier `_modifier` or `_key_value`.
    'selector-class-pattern': [
      String.raw`^(c|p)(-[a-z0-9]+)+(__[a-z0-9]+(-[a-z0-9]+)*)?(_[a-z0-9]+(-[a-z0-9]+)*){0,2}$`,
      { message: 'Class names are BEM: c-block, c-block__element, c-block_modifier.' },
    ],
    // No union class (`.c-a.c-b`), tag, id or universal selector; a modifier may style its own
    // block's elements (`.c-a_on .c-a__b`): two classes, one descendant.
    'selector-max-class': 2,
    'selector-max-compound-selectors': 2,
    'selector-max-id': 0,
    'selector-max-universal': 0,
    'selector-max-type': 0,
    // Every element is written flat with its full class: no `&__element`, no `&-suffix`.
    'selector-disallowed-list': [
      ['/&(__|-)/'],
      { message: 'Write the full class (.c-block__element), never &__ or &-.' },
    ],
    'selector-combinator-disallowed-list': ['>', '+', '~'],
    'max-nesting-depth': [1, { ignoreAtRules: ['media', 'container'] }],
    'at-rule-disallowed-list': ['keyframes'],
    'declaration-no-important': true,
    // A width in `ch` holds room for a text that is absent or shorter than its widest.
    'declaration-property-value-disallowed-list': [
      { '/^(width|min-width|max-width|flex-basis|inline-size)$/': [String.raw`/\dch\b/i`] },
      {
        message:
          'A width in `ch` holds room for a text that is absent or shorter than its widest (ui-look): let the text take its real width and the line move.',
      },
    ],
    // A widget's or feature's style sets no padding, margin or inset of its own; today's places are counted and only shrink.
    'onart/spacing-ratchet': true,
    'scale-unlimited/declaration-strict-value': [
      TOKEN_PROPERTIES,
      { ignoreValues: ALLOWED_VALUES, ignoreFunctions: false, disableFix: true },
    ],
  },
};
