/**
 * Where `rig show` and `rig hide` put an instance's window: pure, on display data the
 * route reads through `AgentPort.displays()`. `center` is the middle of the primary display (the window
 * is shown there, inactive, so the user can look); `away` is the spot an instance starts at, just past
 * the virtual screen (`planWindow`), where nobody sees it.
 */
import { planWindow } from '../instance.ts';

import type { AgentDisplays, AgentRect } from '../ports.ts';

/** The two places a window can be put. */
export const WINDOW_SPOTS = ['center', 'away'] as const;

/** One of {@link WINDOW_SPOTS}. */
export type WindowSpot = (typeof WINDOW_SPOTS)[number];

/** A window's top-left corner in DIP. */
export interface Corner {
  readonly x: number;
  readonly y: number;
}

/** The corner that centres a window of `bounds` on the primary display (never left of or above it). */
const centred = (displays: AgentDisplays, bounds: AgentRect): Corner => {
  const { primary } = displays;
  return {
    x: primary.x + Math.max(0, Math.round((primary.width - bounds.width) / 2)),
    y: primary.y + Math.max(0, Math.round((primary.height - bounds.height) / 2)),
  };
};

/** The corner just past the virtual screen, as an instance starts (the size does not move it). */
const away = (displays: AgentDisplays, bounds: AgentRect): Corner => {
  const { x, y } = planWindow(displays.all, { width: bounds.width, height: bounds.height });
  return { x, y };
};

/** The corner of `spot` for a window with outer `bounds`. */
export const cornerFor = (spot: WindowSpot, displays: AgentDisplays, bounds: AgentRect): Corner =>
  spot === 'center' ? centred(displays, bounds) : away(displays, bounds);
