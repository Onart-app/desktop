/**
 * The measures of the memory window that the script needs: every block of the list (the engine's, a part's) is one
 * fixed height, the desktop window 460 px wide with 48 px blocks and 32 px heads, the phone's sheet 56 px blocks and 44 px heads. `lineChars`
 * is line 2's budget before its parts drop (what is left of the block beside the 20 px icon and its gap: ≈ 380 px of 460 beside the two buttons → ≈ 58 characters at 12 px;
 * ≈ 260 px on a 360 px phone → 42). The window sets the block and head heights as custom properties from here (a stylesheet takes tokens
 * only), so the test and the stylesheet read one number.
 */
export interface WindowMeasures {
  /** A block's height, px. */
  rowPx: number;
  /** A group head's height, px. */
  headPx: number;
  /** Line 2's character budget. */
  lineChars: number;
}

/** The desktop window's measures. */
const DESKTOP_MEASURES: WindowMeasures = { rowPx: 48, headPx: 32, lineChars: 58 };

/** The phone sheet's measures. */
const PHONE_MEASURES: WindowMeasures = { rowPx: 56, headPx: 44, lineChars: 42 };

/** The measures for a desktop window or a phone sheet. */
export const measuresOf = (phone: boolean): WindowMeasures =>
  phone ? PHONE_MEASURES : DESKTOP_MEASURES;
