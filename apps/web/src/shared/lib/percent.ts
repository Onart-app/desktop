/** What a product like `0.29 * 100` (28.999999999999996) is short by: a fraction that is a whole percent reads as that percent. */
const EPSILON = 1e-9;

/**
 * A fraction of the whole (0 to 1) as the whole percent every screen reads: floored, never above 100 and never below 0, so a
 * tile, a history circle, a bar and an accessible value say the same number for one fraction. A share that is not a finite
 * number reads 0. The one door from a fraction to a percent; a template never does this sum.
 */
export const fractionPercent = (fraction: number): number =>
  Number.isFinite(fraction) ? Math.min(100, Math.max(0, Math.floor(fraction * 100 + EPSILON))) : 0;
