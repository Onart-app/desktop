import {
  fitSide,
  fitSizeInto,
  followRatio,
  freeSideRange,
  profileSize,
  ratioOfAspect,
  sameSize,
  tileOf,
} from '@onart/contracts';

import type { ModelInfo } from '@onart/contracts';

/** The sides a frame of the model may have (`ModelInfo.limits`): each from `minSide` to `maxSide`, in whole pixels. */
type ModelLimits = NonNullable<ModelInfo['limits']>;

/** A width and a height in px. */
export interface Size {
  width: number;
  height: number;
}

/** Which side a slider moves. */
export type Side = 'width' | 'height';

/**
 * What decides the draft's size: the ratio tile, the «Розмір» the user chose (`base`, the pixel
 * count of a `base × base` square; `null`: the profile's own `longSide`), an explicit size when the user moved a slider
 * or reshaped it (`null`: the tile at the «Розмір»), whether the proportions are locked, and the ratio a locked custom
 * size holds (`null`: the tile's). Unlocked, the sides move on their own and the tiles show no ratio. `long` is the measure a
 * ratio tile keeps: false, the area (the profile's own); true, the long side the sliders show. A slider's input
 * sets it, even on a size equal to the profile's own; a profile's apply or a «Розмір» returns it. It is state, never read off the values.
 */
export interface SizeState {
  aspect: string;
  size: Size | null;
  locked: boolean;
  ratio: number | null;
  base: number | null;
  long: boolean;
}

/** What the size math needs besides the state: the model's sides and the profile's long side. */
export interface SizeContext {
  limits: ModelLimits;
  longSide: number;
}

/**
 * The state after a profile or a model is chosen, or a ratio tile is pressed: the tile's own size, locked, at the
 * profile's «Розмір» (`base` `null`) or at the one given; the base is an area again (`long` false).
 */
export const resetSize = (aspect: string, base: number | null = null): SizeState => ({
  aspect,
  size: null,
  locked: true,
  ratio: null,
  base,
  long: false,
});

/** The size the tile gets at the state's «Розмір» (the profile's own `longSide` when none was chosen). */
function ownSize(state: SizeState, context: SizeContext): Size {
  return profileSize(state.aspect, state.base ?? context.longSide, context.limits);
}

/** The size on screen: the explicit one held inside the model's sides and pixel count (its shape kept), else the tile's at the «Розмір». */
export function currentSize(state: SizeState, context: SizeContext): Size {
  return state.size === null ? ownSize(state, context) : fitSizeInto(state.size, context.limits);
}

/** The ratio the sliders hold while locked. */
export const heldRatio = (state: SizeState): number => state.ratio ?? ratioOfAspect(state.aspect);

/**
 * The state forgets what equals the profile's own: a size that is the tile's at the «Розмір» (and a ratio it
 * held), then a «Розмір» that is the profile's `longSide` while no explicit size stands (the profile is not «Свій»).
 */
export function settle(state: SizeState, context: SizeContext): SizeState {
  const same = state.size !== null && sameSize(state.size, ownSize(state, context));
  const next = same ? { ...state, size: null, ratio: null } : state;
  return next.size === null && next.base === context.longSide ? { ...next, base: null } : next;
}

/**
 * A slider moved `side` to `value`. Locked, the other side follows by the held ratio; unlocked, only this
 * side moves, in whole pixels inside the limits. A size that lands on the profile's own is no override, but the slider
 * has still set the base: the long side (`long`).
 */
export function moveSide(
  state: SizeState,
  context: SizeContext,
  side: Side,
  value: number,
): SizeState {
  const now = currentSize(state, context);
  const partner = side === 'width' ? now.height : now.width;
  const size = state.locked
    ? followRatio(side, value, heldRatio(state), context.limits)
    : {
        ...now,
        [side]: Math.min(
          fitSide(value, context.limits),
          freeSideRange(partner, context.limits).max,
        ),
      };
  // the sliders own the exact pixels: «Розмір» is then the size's equivalent
  return settle({ ...state, size, base: null, long: true }, context);
}

/**
 * The size of a `ratio` frame whose long side is `long`: the long side as given (a whole pixel, inside the limits), the
 * short side `long / ratio` or `long × ratio` rounded to a whole pixel and kept inside the limits. Only the sides are bent by the
 * bounds, never the long side, so the long side of the result is the one asked for: the sizes of two ratios from one long side
 * come back to it. Pure.
 *
 * It is not `followRatio` (contracts `size-at-area.ts`): that one moves the long side at extreme ratios and would break the round trip.
 */
export function sizeOnLongSide(ratio: number, long: number, limits: ModelLimits): Size {
  const side = fitSide(long, limits);
  const sides =
    ratio >= 1
      ? { width: side, height: fitSide(side / ratio, limits) }
      : { width: fitSide(side * ratio, limits), height: side };
  // a model with a pixel count of its own lets the long side give way when the shape would pass it
  return fitSizeInto(sides, limits);
}

/**
 * A ratio tile was pressed: the shape changes, never the base and never the measure that holds it (`long`). Where
 * a slider set the base (`long`) the new shape is laid on the long side the sliders show, so a square at 2048 → 16:9 is 2048 × 1152
 * and the square again is 2048 × 2048, whatever the 16:9 rounded to. Else the state keeps its «Розмір» (the profile's own, or the
 * one a profile or a frame brought), which the tile is laid at. Locked again either way.
 */
export function pressTile(state: SizeState, context: SizeContext, aspect: string): SizeState {
  const shaped = { ...resetSize(aspect, state.base), long: state.long };
  if (!state.long) {
    return settle(shaped, context);
  }
  const shown = currentSize(state, context);
  const size = sizeOnLongSide(
    ratioOfAspect(aspect),
    Math.max(shown.width, shown.height),
    context.limits,
  );
  return settle({ ...shaped, size }, context);
}

/**
 * The lock was pressed. Unlocking keeps the size and frees the sides. Locking holds the proportions the
 * sizes have now: the tile they match (it becomes the format again), else their own ratio.
 */
export function setLocked(
  state: SizeState,
  context: SizeContext,
  aspects: readonly string[],
  locked: boolean,
): SizeState {
  if (!locked) {
    return { ...state, locked: false };
  }
  const now = currentSize(state, context);
  const tile = tileOf(now, aspects, context.limits);
  if (tile !== undefined) {
    return settle(
      { aspect: tile, size: now, locked: true, ratio: null, base: state.base, long: state.long },
      context,
    );
  }
  return { ...state, size: now, locked: true, ratio: now.width / now.height };
}

/**
 * Whether the user gave an edit a shape of his own: a ratio tile pressed (`ratioPicked`), a side moved, the lock freed. Until then
 * the edit keeps the first reference's proportion and the request names none; from then on the controls act as outside an edit and
 * the request carries the shape (the adapter samples on a latent of that size).
 */
export const shapeChosen = (state: SizeState, ratioPicked: boolean): boolean =>
  ratioPicked || state.size !== null || state.ratio !== null || !state.locked;

/**
 * What the request carries for the size on screen: the ratio while the size is the profile's own, the ratio with the
 * chosen «Розмір» (`size`, the side of the square: the studio lays the ratio on it, `core` `resolveSize`, in every mode),
 * or the explicit width and height once the sliders set them. The panel never expands «Розмір» itself.
 */
export function requestSizeOf(
  state: Pick<SizeState, 'aspect' | 'size' | 'base'>,
  limits?: ModelLimits,
): {
  aspect: string | Size;
  size?: number;
} {
  if (state.size !== null) {
    const { width, height } = fitSizeInto(state.size, limits);
    return { aspect: { width, height } };
  }
  return state.base === null
    ? { aspect: state.aspect }
    : { aspect: state.aspect, size: state.base };
}
