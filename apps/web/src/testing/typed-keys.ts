import type { Keycaps } from '../shared/lib/index.ts';

/**
 * Keycaps typed by hand, for a test of a component that only draws the keycaps it is given. Product code never does this: its keycaps
 * come from a row of `SHORTCUTS` (`shortcutKeys`).
 */
export const typedKeys = (text: string): Keycaps => text as Keycaps;
