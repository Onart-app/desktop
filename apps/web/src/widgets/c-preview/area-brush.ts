import { clamp } from '../../shared/lib/index.ts';
import { BRUSH_MAX, BRUSH_MIN } from '../../shared/ui/index.ts';

/** One press of [ or ] changes the tip by this factor, so a few presses cross the whole range. */
const BRUSH_STEP = 1.25;

/** The tip's diameter after a press of [ (`-1`) or ] (`1`): a quarter smaller or bigger, at least a pixel, within `BRUSH_MIN`..`BRUSH_MAX`. */
export function stepBrush(current: number, direction: -1 | 1): number {
  const scaled = Math.round(direction > 0 ? current * BRUSH_STEP : current / BRUSH_STEP);
  return clamp(scaled === current ? current + direction : scaled, BRUSH_MIN, BRUSH_MAX);
}
