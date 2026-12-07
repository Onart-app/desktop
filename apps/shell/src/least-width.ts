/**
 * The studio window's least width, computed from what the SPA's top bar holds at its narrowest: below it the bar's window
 * buttons (close above all) would be pushed out of the window. Every size here is a token of the SPA's `variables.sass`
 * (`least-width.test.ts` reads the file and fails when one drifts) and the parts are the bar's own
 * (`apps/web/src/widgets/c-top-bar/index.vue`; the same test fails when the bar gains a part this table does not know).
 *
 * The narrowest bar is the full PC bar: the keys and QR icons and the rule before them stand in it
 * (the bar never folds them into a menu; the shell is the PC, where both work), the memory pill is its two icons, the disk pill
 * is its icon and its figure, the queue pill is its icon alone. The gaps between its
 * parts tighten from 8 to 4 px while the bar is narrow ({@link TIGHT_BELOW}).
 */

/** An icon button, and the icon-only pills of the bar (queue, downloads, history, notifications). Token `icon-btn`. */
const ICON_BUTTON = 32;
/** An icon's own size. Token `icon`. */
const GLYPH = 20;
/** A 1 px rule. Token `hairline`. */
const HAIRLINE = 1;
/** Space steps `.5`, `1`, `2`, `4` and `10`. */
const SPACE_HALF = 2;
const SPACE_1 = 4;
const SPACE_2 = 8;
const SPACE_3 = 12;
const SPACE_4 = 16;
const SPACE_10 = 40;
/** The word of the update button (its text at the value size, in Ukrainian, the wider of the two languages), in px; the button adds its icon, the gap after it and its two `space-3` sides. */
const UPDATE_WORD = 60;
/** The disk pill's figure («100,0GB» at the label size, tabular digits), in px: the number grows the pill, so the least width holds a long one. */
const DISK_FIGURE = 48;
/** The logo's height (exception `onart-mark`) and the ratio of its view box (112 × 36). */
const LOGO_HEIGHT = 22;
const LOGO_RATIO = 112 / 36;
/** The parts of the bar's row at its narrowest, by the name of their `c-top-bar__<name>` class, in order. */
export const BAR_PARTS_KEPT = [
  'title',
  'memory',
  'disk',
  'split',
  'status',
  'downloads',
  'history',
  'notifications',
  'rule',
  'keys',
  'qr',
  'gear',
  'rule', // the update block's own, between the gear and the button
  'update',
  'window',
] as const;

/** The sizes the model stands on, by the name of the SPA token each one is; the test compares them with the token table. */
export const BAR_TOKENS = {
  'icon-btn': ICON_BUTTON,
  icon: GLYPH,
  hairline: HAIRLINE,
  'space-.5': SPACE_HALF,
  'space-1': SPACE_1,
  'space-2': SPACE_2,
  'space-3': SPACE_3,
  'space-4': SPACE_4,
  'space-10': SPACE_10,
  'onart-mark': LOGO_HEIGHT,
} as const;

/**
 * The width of the bar's content with every part at its narrowest, from the bar's left edge to the window buttons' right edge
 * (they reach into the bar's right padding). `tight` is the narrow bar's 4 px gaps, else the usual 8 px ones.
 */
export function barContent(tight: boolean): number {
  const gap = tight ? SPACE_2 - SPACE_1 : SPACE_2;
  const buttonGap = tight ? SPACE_HALF : SPACE_2;
  // the memory pill: the two icons with their 8 px sides, the gaps and the rule between them
  const memory = 4 * SPACE_2 + 2 * GLYPH + HAIRLINE;
  // the disk pill: its icon and its figure with the 8 px sides and the 8 px between them
  const disk = 2 * SPACE_2 + SPACE_2 + GLYPH + DISK_FIGURE;
  // the rule, the three buttons and the bar's padding that they absorb
  const controls = SPACE_4 + HAIRLINE + 3 * ICON_BUTTON + 3 * buttonGap;
  const widths =
    LOGO_HEIGHT * LOGO_RATIO +
    memory +
    disk +
    HAIRLINE + // the rule between the disk pill and the group
    HAIRLINE + // the rule between the group and the keys
    HAIRLINE + // the rule between the gear and the update button
    7 * ICON_BUTTON + // queue, downloads, history, notifications, keys, QR, gear
    GLYPH + // the update button, drawn while a newer version stands (the bar is held wide enough for it): its icon,
    SPACE_1 + // the gap after the icon,
    UPDATE_WORD + // the word
    2 * SPACE_3 + // and the button's two sides
    controls;
  return SPACE_4 + widths + (BAR_PARTS_KEPT.length - 1) * gap;
}

/**
 * The bar's width, minus its two paddings, from which the gaps are the usual 8 px: the least the bar needs with them. The
 * bar's narrow rule (`@container bar (max-width: …)`) names this number, rounded up.
 */
export const TIGHT_BELOW = Math.ceil(barContent(false) - 2 * SPACE_4);

/**
 * The margin kept after the logo at the least width: the room that the queue's count and the like grow into, without the window
 * buttons leaving the window.
 */
const LOGO_MARGIN = SPACE_10;

/** The studio window's least width in DIP: the narrowest bar and the margin after the logo, rounded up. */
export const LEAST_WINDOW_WIDTH = Math.ceil(barContent(true) + LOGO_MARGIN);

/** Half of a Full HD screen: a window snapped beside another still fits, and the PC's layout always stands, never the phone's. */
const COMFORT_WIDTH = 960;

/** The window's minimum width: the comfort width, and never less than its top bar needs. */
export const WINDOW_MIN_WIDTH = Math.max(LEAST_WINDOW_WIDTH, COMFORT_WIDTH);
