import { clamp, formatDecimal } from '../../lib/index.ts';

/** The range a slider moves in. */
export interface SliderRange {
  min: number;
  max: number;
  step: number;
  /** The only values a slider may rest on, ascending (a zoom's 90%, 100%, 110%): then `step` is not used. */
  stops?: readonly number[] | undefined;
}

/** The stops of a range, or `undefined` when it has none (or one, which has no travel). */
function stopsOf(range: SliderRange): readonly number[] | undefined {
  return range.stops !== undefined && range.stops.length > 1 ? range.stops : undefined;
}

/** How far along the track (0 to 1) `value` stands when the stops are spaced evenly by index: between two stops it is linear. */
function stopShare(value: number, stops: readonly number[]): number {
  const last = stops.length - 1;
  const below = stops.findLastIndex((stop) => stop <= value);
  if (below < 0) {
    return 0;
  }
  if (below >= last) {
    return 1;
  }
  const from = stops[below] ?? value;
  const to = stops[below + 1] ?? value;
  return (below + (value - from) / (to - from)) / last;
}

/** The index of the stop at `share` (0 to 1) of an evenly spaced track. */
function stopIndex(share: number, stops: readonly number[]): number {
  return Math.round(clamp(share, 0, 1) * (stops.length - 1));
}

/** The index of the stop nearest to `value`. */
function nearestStop(value: number, stops: readonly number[]): number {
  let best = 0;
  for (const [at, stop] of stops.entries()) {
    if (Math.abs(stop - value) < Math.abs((stops[best] ?? stop) - value)) {
      best = at;
    }
  }
  return best;
}

/**
 * The nearest allowed value to `value`: the nearest stop when the range has `stops`, else on the step grid anchored at `min`, inside the range.
 * `coarse` (Shift) makes the grid ten times wider. Rounded to 4 decimals so 0.1 steps stay clean.
 */
export function snapValue(value: number, range: SliderRange, coarse = false): number {
  const stops = stopsOf(range);
  if (stops !== undefined) {
    return stops[nearestStop(value, stops)] ?? value;
  }
  const unit = range.step * (coarse ? 10 : 1);
  const snapped = Math.round((value - range.min) / unit) * unit + range.min;
  return Number(clamp(snapped, range.min, range.max).toFixed(4));
}

/**
 * The value one key or wheel notch away: `direction` (1 or -1) times `times` steps from `value`, or, with `stops`, that many stops from it
 * (the ends hold): from a value between two stops the first step reaches the stop on the side of `direction`, so no stop is skipped. The
 * caller snaps the result.
 */
export function stepValue(value: number, direction: 1 | -1, range: SliderRange, times = 1): number {
  const stops = stopsOf(range);
  if (stops === undefined) {
    return value + direction * range.step * times;
  }
  const below = stops.findLastIndex((stop) => stop <= value);
  const onStop = stops[below] === value;
  // between two stops the lower one counts as one step towards «down» already
  const from = onStop || direction > 0 ? below : below + 1;
  const at = clamp(from + direction * times, 0, stops.length - 1);
  return stops[at] ?? value;
}

/** A relative drag in progress: where it started and how far it has gone. */
export interface Drag {
  /** The value when the pointer went down. */
  start: number;
  /** The pointer's travel since, in px. */
  deltaX: number;
  /** The track's width in px. */
  trackWidth: number;
  /** Shift is held: the coarse grid. */
  coarse?: boolean;
}

/**
 * The value of a relative drag: the start value moved by the dragged share of the track, so
 * grabbing the slider anywhere never makes the value jump.
 */
export function dragValue(drag: Drag, range: SliderRange): number {
  if (drag.trackWidth <= 0) {
    return drag.start;
  }
  const stops = stopsOf(range);
  if (stops !== undefined) {
    const share = stopShare(drag.start, stops) + drag.deltaX / drag.trackWidth;
    return stops[stopIndex(share, stops)] ?? drag.start;
  }
  const moved = ((range.max - range.min) * drag.deltaX) / drag.trackWidth;
  return snapValue(drag.start + moved, range, drag.coarse ?? false);
}

/** The value under a point `share` (0 to 1) of the way along the track: the nearest on the step grid, or the nearest stop by position. */
export function valueAt(share: number, range: SliderRange): number {
  const stops = stopsOf(range);
  if (stops !== undefined) {
    return stops[stopIndex(share, stops)] ?? range.min;
  }
  return snapValue(range.min + (range.max - range.min) * clamp(share, 0, 1), range);
}

/** What a press on a compact slider lands on: the room of the icon at its start, the one at its end, or the track between. */
export type CompactPart = 'start' | 'end' | 'track';

/** A compact slider's box and its two icons on the x axis, in px: where the track starts and ends, where the first icon ends and the last one begins. */
export interface CompactBox {
  left: number;
  right: number;
  startIconRight: number;
  endIconLeft: number;
  /** How far past an icon its room reaches towards the track. */
  reach: number;
}

/** The part of a compact slider the press at `x` is on. */
export function compactPart(x: number, box: CompactBox): CompactPart {
  if (x <= box.startIconRight + box.reach) {
    return 'start';
  }
  return x >= box.endIconLeft - box.reach ? 'end' : 'track';
}

/** The filled share of the track, 0 to 100; with `stops`, by the stop's index, so every stop is the same travel from the next. */
export function fillPercent(value: number, range: SliderRange): number {
  const stops = stopsOf(range);
  if (stops !== undefined) {
    return stopShare(value, stops) * 100;
  }
  if (range.max === range.min) {
    return 0;
  }
  return clamp(((value - range.min) / (range.max - range.min)) * 100, 0, 100);
}

/**
 * Where a notch at `percent` (0 to 100) stands on the x axis, in px: on the box the fill is drawn in (`left`, `width`: the inset well, not the full track),
 * so at 0 it is at the well's start, at 50 in its middle and at 100 where a full fill ends.
 */
export function notchX(percent: number, left: number, width: number): number {
  return left + (width * percent) / 100;
}

/** A value as the slider shows it: at most 2 decimals with a comma (as every other number of the UI), no trailing zeros, then the unit. */
export function formatSliderValue(value: number, unit = ''): string {
  return formatDecimal(value, unit);
}

/** The number typed into the slider's input (a comma is a decimal point), or `null` when it is not one. */
export function parseSliderInput(text: string): number | null {
  const value = Number.parseFloat(text.trim().replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Whether a notch at `notchX` would cross a label that spans `labelLeft`..`labelRight` (all in px on one axis): within `margin` of either end counts, so the
 * line never touches a letter (the model card's «Довга сторо|на»). The slider then draws the notch as ticks at the track's two edges, clear of the text.
 */
export function notchCrossesLabel(
  notchX: number,
  labelLeft: number,
  labelRight: number,
  margin = 4,
): boolean {
  return notchX >= labelLeft - margin && notchX <= labelRight + margin;
}
