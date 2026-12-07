import { clamp, scrollsSideways, spread } from '../../lib/index.ts';

import type { Pair, Point } from '../../lib/index.ts';

// the stage's coordinates are the fingers' (`shared/lib/fingers.ts`)
export type { Pair, Point };

/** A width and a height in px. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * The stage: its size, and the room kept around the picture at fit (the view's computed padding). `insetY` is the room above;
 * `insetBottom` the room below when it differs (the viewer keeps the foot clear for its floating bar), else it is `insetY` too.
 */
export interface View extends Size {
  readonly insetX: number;
  readonly insetY: number;
  readonly insetBottom?: number;
}

/** The room kept below the picture at fit. */
export const bottomInset = (view: View): number => view.insetBottom ?? view.insetY;

/** Where the picture is: its top-left in the view and CSS px per image px. */
export interface Zoom {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** What a picture is placed in: its pixel size, the view and the screen's device pixel ratio. */
export interface Scene {
  readonly image: Size;
  readonly view: View;
  readonly dpr: number;
}

/** The lowest and the highest scale a picture may have in a view. */
export interface Limits {
  readonly min: number;
  readonly max: number;
}

/** The highest level, in device pixels per image pixel (1600%). */
export const MAX_LEVEL = 16;
/** One key press multiplies or divides the scale by this (two presses = ×2). */
export const KEY_STEP = Math.SQRT2;
/** One wheel event changes the scale by at most this factor (the Chromium PDF viewer's clamp). */
export const WHEEL_STEP_MAX = 1.25;
/** Px of wheel delta per e-fold of zoom: a pinch reports deltaY = −100·ln(scale) (Chromium). */
export const WHEEL_ZOOM_PX = 100;
/** Px a line of `deltaMode` 1 is worth. */
export const LINE_PX = 16;

/** How close two scales must be to count as the same level (0.1%). */
const SAME_LEVEL = 0.001;

/** Both sizes have room: nothing can be placed in a view or an image of zero width or height. */
const hasRoom = (image: Size, view: Size): boolean =>
  image.width > 0 && image.height > 0 && view.width > 0 && view.height > 0;

/** The scale at which the picture fits the view minus its insets (contain; may exceed 100%). */
export function fitScale(image: Size, view: View): number {
  if (!hasRoom(image, view)) {
    return 1;
  }
  // a view narrower than its own insets still gets a picture (one px of room), never a zero or negative scale
  const room = {
    width: Math.max(view.width - 2 * view.insetX, 1),
    height: Math.max(view.height - view.insetY - bottomInset(view), 1),
  };
  return Math.min(room.width / image.width, room.height / image.height);
}

/** The scale of 100%: one image pixel per device pixel. */
export function actualScale(dpr: number): number {
  return 1 / dpr;
}

/** The allowed scales: `[fit, max(fit, MAX_LEVEL / dpr)]`. */
export function scaleLimits(image: Size, view: View, dpr: number): Limits {
  const min = fitScale(image, view);
  return { min, max: Math.max(min, MAX_LEVEL / dpr) };
}

/**
 * Whether 100 % is a level the picture can have in this view: the fit scale is the lowest (nothing smaller than the
 * whole picture), so a small frame, or a big screen, whose fit is already 100 % or more has no 100 % to go to.
 */
export function canShowActual(image: Size, view: View, dpr: number): boolean {
  return actualScale(dpr) > fitScale(image, view) * (1 + SAME_LEVEL);
}

/**
 * Where a double click at fit goes: 100 % when that is above fit, else 200%, else (a fit already past 200%) twice
 * the fit, so the double click always shows more of the picture.
 */
export function doubleClickScale(image: Size, view: View, dpr: number): number {
  const fit = fitScale(image, view);
  const ladder = [actualScale(dpr), 2 * actualScale(dpr)];
  return ladder.find((scale) => scale > fit * (1 + SAME_LEVEL)) ?? 2 * fit;
}

/** A picture's box on the screen, in the view's px: where it lies after its zoom. */
export interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The box the picture covers on the screen at `zoom` (its top-left and its size times the scale): the layer the transparency
 * checkerboard is drawn on, so the checkerboard stands still while the picture slides over it.
 */
export function screenBox(zoom: Zoom, image: Size): ScreenBox {
  return {
    x: zoom.x,
    y: zoom.y,
    width: image.width * zoom.scale,
    height: image.height * zoom.scale,
  };
}

/**
 * Where a picture `size` tall that does not fill the view's height stands: centred between the room kept above and the room kept below
 * (the view's middle when the two are equal), never outside the view.
 */
function centredY(size: number, view: View): number {
  const bottom = bottomInset(view);
  if (bottom === view.insetY) {
    return (view.height - size) / 2;
  }
  const top = view.insetY + (view.height - view.insetY - bottom - size) / 2;
  return clamp(top, 0, view.height - size);
}

/** The picture at fit, centred in the room the insets leave. */
export function fitted(image: Size, view: View): Zoom {
  if (!hasRoom(image, view)) {
    return { scale: 1, x: 0, y: 0 };
  }
  const scale = fitScale(image, view);
  return {
    scale,
    x: (view.width - image.width * scale) / 2,
    y: centredY(image.height * scale, view),
  };
}

/** One axis of `clampPan`: the picture's edge position for a given room. */
function clampAxis(position: number, size: number, room: number): number {
  return size > room ? clamp(position, room - size, 0) : (room - size) / 2;
}

/** Keeps the picture inside its bounds per axis: larger than the view → no gap at either edge; smaller → centred (vertically in the room the insets leave). */
export function clampPan(zoom: Zoom, image: Size, view: View): Zoom {
  if (!hasRoom(image, view)) {
    return zoom;
  }
  return {
    scale: zoom.scale,
    x: clampAxis(zoom.x, image.width * zoom.scale, view.width),
    y:
      image.height * zoom.scale < view.height
        ? centredY(image.height * zoom.scale, view)
        : clampAxis(zoom.y, image.height * zoom.scale, view.height),
  };
}

/** The scale `scale` (clamped to the limits) with the image point under `point` kept under it, then `clampPan`. */
export function zoomTo(zoom: Zoom, scale: number, point: Point, scene: Scene): Zoom {
  const { image, view, dpr } = scene;
  if (!hasRoom(image, view)) {
    return zoom;
  }
  const limits = scaleLimits(image, view, dpr);
  const next = clamp(scale, limits.min, limits.max);
  const ratio = next / zoom.scale;
  return clampPan(
    {
      scale: next,
      x: point.x - (point.x - zoom.x) * ratio,
      y: point.y - (point.y - zoom.y) * ratio,
    },
    image,
    view,
  );
}

/** The point halfway between the two fingers of a pair. */
const midpoint = ([a, b]: Pair): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * A pinch: `start` is the zoom when the second finger went down, `from` the two fingers then and `to` where
 * they are now. The scale follows the fingers' spread (clamped to the limits, like every other zoom) and the image
 * point that was under their midpoint stays under it as it moves, so the picture is zoomed and dragged by the same
 * hand; then `clampPan`. Fingers closer than 1 px at the start give no ratio, and the picture stays as it was.
 */
export function pinchTo(start: Zoom, from: Pair, to: Pair, scene: Scene): Zoom {
  const { image, view, dpr } = scene;
  const before = spread(from);
  if (!hasRoom(image, view) || before < 1 || start.scale <= 0) {
    return start;
  }
  const limits = scaleLimits(image, view, dpr);
  const next = clamp(start.scale * (spread(to) / before), limits.min, limits.max);
  const ratio = next / start.scale;
  const [was, now] = [midpoint(from), midpoint(to)];
  return clampPan(
    {
      scale: next,
      x: now.x - (was.x - start.x) * ratio,
      y: now.y - (was.y - start.y) * ratio,
    },
    image,
    view,
  );
}

/** A pinch that ends this close to fit (within 4%) lands on fit, so the swipes come back without a double tap. */
const FIT_SNAP = 1.04;

/** The zoom a finished pinch settles at: `fitted` when it is within `FIT_SNAP` of fit, else as it is. */
export function settled(zoom: Zoom, image: Size, view: View): Zoom {
  return hasRoom(image, view) && zoom.scale < fitScale(image, view) * FIT_SNAP
    ? fitted(image, view)
    : zoom;
}

/** Moves the picture by `by` view px, then `clampPan`. */
export function panBy(zoom: Zoom, by: Point, image: Size, view: View): Zoom {
  return clampPan({ scale: zoom.scale, x: zoom.x + by.x, y: zoom.y + by.y }, image, view);
}

/** What `deltaMode` 1 (lines) and 2 (pages) are worth in px; the pixel mode is 1. */
const modeScale = (deltaMode: number, pageHeight: number): number =>
  deltaMode === 1 ? LINE_PX : deltaMode === 2 ? pageHeight : 1;

/**
 * A wheel event in view px: `deltaMode` 1 is `LINE_PX` per line, 2 is the view's height per page. Shift with a
 * vertical-only delta turns it horizontal (a touchpad's own sideways delta is kept as it is).
 */
export function wheelDelta(
  event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>,
  pageHeight: number,
): { readonly dx: number; readonly dy: number } {
  const scale = modeScale(event.deltaMode, pageHeight);
  const dx = event.deltaX * scale;
  const dy = event.deltaY * scale;
  return scrollsSideways(event) && dx === 0 ? { dx: dy, dy: 0 } : { dx, dy };
}

/** The zoom factor of one Ctrl+wheel or pinch event: `exp(−dy / WHEEL_ZOOM_PX)`, clamped to `[1 / WHEEL_STEP_MAX, WHEEL_STEP_MAX]`. */
export function wheelFactor(dy: number): number {
  return clamp(Math.exp(-dy / WHEEL_ZOOM_PX), 1 / WHEEL_STEP_MAX, WHEEL_STEP_MAX);
}

/**
 * The next key step from `scale` in `direction`: × or ÷ `KEY_STEP`, landing on `actual` (100%) when the step would
 * cross it, then clamped to the limits.
 */
export function stepScale(
  scale: number,
  direction: 1 | -1,
  limits: Limits,
  actual: number,
): number {
  const stepped = direction === 1 ? scale * KEY_STEP : scale / KEY_STEP;
  const onActual = Math.abs(scale / actual - 1) < SAME_LEVEL;
  const crosses = (scale < actual && stepped > actual) || (scale > actual && stepped < actual);
  return clamp(crosses && !onActual ? actual : stepped, limits.min, limits.max);
}

/** Whether a key step from `scale` in `direction` goes anywhere: false at fit going out and at the top level going in (within 0.1%). */
export function canStep(scale: number, direction: 1 | -1, limits: Limits): boolean {
  return direction === 1
    ? scale / limits.max < 1 - SAME_LEVEL
    : scale / limits.min > 1 + SAME_LEVEL;
}

/** The level in whole percent of device pixels (`scale · dpr · 100`, rounded). */
export function levelPercent(scale: number, dpr: number): number {
  return Math.round(scale * dpr * 100);
}

/** Whether `zoom` is the fit scale (within 0.1%). */
export function isFit(zoom: Zoom, image: Size, view: View): boolean {
  return Math.abs(zoom.scale / fitScale(image, view) - 1) < SAME_LEVEL;
}

/** Whether `zoom` is exactly 100 % (within 0.1%). */
export function isActual(zoom: Zoom, dpr: number): boolean {
  return Math.abs(zoom.scale * dpr - 1) < SAME_LEVEL;
}

/** The image point at the view's centre, as a fraction of the image. */
function centreFraction(zoom: Zoom, image: Size, view: View): Point {
  return {
    x: (view.width / 2 - zoom.x) / (image.width * zoom.scale),
    y: (view.height / 2 - zoom.y) / (image.height * zoom.scale),
  };
}

/** The picture with `scale`, placed so that the image fraction `at` sits at the view's centre, then `clampPan`. */
function centredOn(at: Point, scale: number, image: Size, view: View): Zoom {
  return clampPan(
    {
      scale,
      x: view.width / 2 - at.x * image.width * scale,
      y: view.height / 2 - at.y * image.height * scale,
    },
    image,
    view,
  );
}

/**
 * The zoom for the next frame: the same scale and the same relative spot (the image point at the view's centre, as a
 * fraction of the image) when `next` has `previous`'s size and `zoom` is not fit; else `fitted(next, view)`.
 */
export function carryOver(zoom: Zoom, previous: Size, next: Scene): Zoom {
  const { image, view, dpr } = next;
  const same = previous.width === image.width && previous.height === image.height;
  if (!hasRoom(image, view) || !same || isFit(zoom, previous, view)) {
    return fitted(image, view);
  }
  const limits = scaleLimits(image, view, dpr);
  return centredOn(
    centreFraction(zoom, previous, view),
    clamp(zoom.scale, limits.min, limits.max),
    image,
    view,
  );
}

/**
 * After the view resized: fit stays fit; a zoomed picture keeps its scale (raised to the new fit) and the image point at
 * the centre. A view or an image without room returns `zoom` as it is.
 */
export function resized(zoom: Zoom, before: View, after: Scene): Zoom {
  const { image, view, dpr } = after;
  if (!hasRoom(image, view)) {
    return zoom;
  }
  if (!hasRoom(image, before) || isFit(zoom, image, before)) {
    return fitted(image, view);
  }
  const limits = scaleLimits(image, view, dpr);
  return centredOn(
    centreFraction(zoom, image, before),
    clamp(zoom.scale, limits.min, limits.max),
    image,
    view,
  );
}

/** The image pixel under a point of the view (the same coordinates as `Zoom.x` and `Zoom.y`); outside the picture it lies past `0..width` / `0..height`. */
export function toImage(zoom: Zoom, point: Point): Point {
  return { x: (point.x - zoom.x) / zoom.scale, y: (point.y - zoom.y) / zoom.scale };
}
