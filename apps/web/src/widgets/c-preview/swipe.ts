import { clamp } from '../../shared/lib/index.ts';

/** The axis a gesture locks to: sideways steps through the frames, vertical closes or opens the info. */
export type Axis = 'x' | 'y';

/** What a finished gesture asks for: a neighbour, closing the preview, opening the sheet, or a spring back. */
export type SwipeOutcome = 'next' | 'previous' | 'close' | 'open' | 'back';

/** One pointer reading, `t` in ms. */
export interface Sample {
  t: number;
  x: number;
  y: number;
}

/** The sizes a gesture is judged against, and which neighbours exist. */
export interface SwipeContext {
  /** The stage's width in px. */
  width: number;
  /** The stage's height in px. */
  height: number;
  /** The info sheet's height in px. */
  sheet: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

/** The finger must travel this far before the gesture picks an axis, in px. */
export const AXIS_LOCK_PX = 10;
/** A sideways drag commits at this share of the stage's width. */
const STEP_RATIO = 0.25;
/** A drag down closes at this share of the stage's height. */
const CLOSE_RATIO = 0.2;
/** A drag up opens the sheet at this share of the sheet's height; a drag down closes it at the same share. */
const SHEET_RATIO = 0.25;
/** A flick is at least this fast, in px per ms. */
const FLICK_SPEED = 0.4;
/** A flick travels at least this far, in px. */
const FLICK_MIN_PX = 24;
/** The rubber band's stiffness (iOS uses 0.55): the share of the finger's travel the picture shows at first. */
const RUBBER = 0.55;
/** The speed is read over this many ms before the finger lifts. */
const VELOCITY_WINDOW_MS = 100;
/** The chrome is fully faded when the picture has been pulled down this share of the stage's height. */
const FADE_RATIO = 0.4;

/** The axis the finger has chosen once it has moved `lock` px, else null (still undecided). */
export function lockAxis(dx: number, dy: number, lock = AXIS_LOCK_PX): Axis | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < lock) {
    return null;
  }
  return Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
}

/**
 * The iOS rubber band: the distance the picture shows for a finger travel of `distance` past an
 * edge that cannot move. It starts at `c` times the travel and flattens towards `extent`, so the
 * picture never leaves the screen; the sign follows the travel.
 */
export function rubberBand(distance: number, extent: number, c = RUBBER): number {
  if (extent <= 0) {
    return 0;
  }
  const travel = Math.abs(distance);
  const shown = (1 - 1 / ((travel * c) / extent + 1)) * extent;
  return Math.sign(distance) * shown;
}

/** The speed of the last `window` ms of `samples` along `axis`, in px per ms (signed); 0 with fewer than two readings. */
export function velocityOf(
  samples: readonly Sample[],
  axis: Axis,
  window = VELOCITY_WINDOW_MS,
): number {
  const last = samples.at(-1);
  if (last === undefined) {
    return 0;
  }
  const first = samples.find((sample) => last.t - sample.t <= window);
  if (first === undefined || first === last || last.t === first.t) {
    return 0;
  }
  return (last[axis] - first[axis]) / (last.t - first.t);
}

/** A quick, long-enough movement in the direction the finger travelled. */
export function isFlick(delta: number, velocity: number): boolean {
  return (
    Math.abs(velocity) >= FLICK_SPEED &&
    Math.abs(delta) >= FLICK_MIN_PX &&
    Math.sign(velocity) === Math.sign(delta)
  );
}

/**
 * Where the picture's track stands for a drag of `delta` px along `axis`. Sideways it follows the
 * finger 1:1, and past the first or last frame it stretches like a rubber band. Down it follows 1:1
 * (up it stays: the sheet moves then, see `sheetShift`).
 */
export function trackOffset(axis: Axis, delta: number, context: SwipeContext): number {
  if (axis === 'x') {
    const blocked = delta > 0 ? !context.hasPrevious : !context.hasNext;
    return blocked ? rubberBand(delta, context.width) : delta;
  }
  return Math.max(0, delta);
}

/** How far a drag up lifts the closed sheet (a negative shift), never past fully open. */
export function sheetShift(delta: number, context: SwipeContext): number {
  return clamp(delta, -context.sheet, 0);
}

/** How far the chrome has faded (0 to 1) when the picture is pulled down by `offset` px. */
export function chromeFade(offset: number, context: SwipeContext): number {
  return context.height <= 0 ? 0 : clamp(offset / (context.height * FADE_RATIO), 0, 1);
}

/** What a sideways drag asks for: the neighbour on that side (left is the next frame), else a spring back. */
function classifySideways(delta: number, velocity: number, context: SwipeContext): SwipeOutcome {
  const far = Math.abs(delta) >= context.width * STEP_RATIO || isFlick(delta, velocity);
  if (!far) {
    return 'back';
  }
  const exists = delta < 0 ? context.hasNext : context.hasPrevious;
  if (!exists) {
    return 'back';
  }
  return delta < 0 ? 'next' : 'previous';
}

/**
 * What the lifted finger asks for. Sideways, a travel of a quarter of the width or a flick steps to
 * the neighbour on that side (left is the next frame) and springs back where there is none. Down
 * closes at a fifth of the height or on a flick; up opens the sheet at a quarter of its height or
 * on a flick.
 */
export function classify(
  axis: Axis,
  delta: number,
  velocity: number,
  context: SwipeContext,
): SwipeOutcome {
  if (axis === 'x') {
    return classifySideways(delta, velocity, context);
  }
  if (delta > 0) {
    return delta >= context.height * CLOSE_RATIO || isFlick(delta, velocity) ? 'close' : 'back';
  }
  return -delta >= context.sheet * SHEET_RATIO || isFlick(delta, velocity) ? 'open' : 'back';
}

/** Whether a drag down of the open sheet closes it: a quarter of its height, or a flick. */
export function closesSheet(delta: number, velocity: number, sheet: number): boolean {
  return delta > 0 && (delta >= sheet * SHEET_RATIO || isFlick(delta, velocity));
}
