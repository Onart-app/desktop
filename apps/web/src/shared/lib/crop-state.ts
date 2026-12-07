import { FRAME_CROP_SCALE, fitSizeInto } from '@onart/contracts';

import { clamp } from './math.ts';
import { dragCrop, edgesOf, isWholePicture, wholePicture } from './crop-rect.ts';

import type { SizeLimits } from '@onart/contracts';
import type { CropDrag, CropGrip, CropReach, CropRect, PictureSize } from './crop-rect.ts';

// The crop tool's state: the frame the new picture will be, and where the old picture lies under it.

/** The most px the frame may reach past the picture on one side: no frame grows without end. */
const CROP_GROW_MAX = 4096;

/** Where the picture lies under the frame: its top left corner and its scale, in px of the frame (the new picture's own pixels). */
interface PicturePlace {
  readonly left: number;
  readonly top: number;
  /** The picture's scale under the frame (1: its own pixels). */
  readonly scale: number;
}

/**
 * What the crop tool holds: the `frame` (the new picture's rectangle, in the px it will have) and the `place` of the old picture under
 * it. The frame passing the picture's edge is a margin a model draws; the picture passing the frame's edge is a part cut off.
 */
export interface CropState {
  readonly frame: CropRect;
  readonly place: PicturePlace;
}

/** What the tool works on: the picture's own size, and whether a model draws a margin (`grow`: the frame may pass the picture's edge). */
export interface CropView {
  readonly size: PictureSize;
  readonly grow: boolean;
}

/** The state a tool starts as: the frame the whole picture, the picture in its own place and scale. */
export function startCrop(size: PictureSize): CropState {
  return { frame: wholePicture(size), place: { left: 0, top: 0, scale: 1 } };
}

/** The picture's box in the frame's px, as it lies now. */
export function placedBox(state: CropState, size: PictureSize): CropRect {
  return {
    left: state.place.left,
    top: state.place.top,
    width: Math.max(1, Math.round(size.width * state.place.scale)),
    height: Math.max(1, Math.round(size.height * state.place.scale)),
  };
}

/** Whether nothing was changed: the frame is the whole picture, in its own place and scale. */
export function isUntouched(state: CropState, size: PictureSize): boolean {
  const { place } = state;
  return (
    isWholePicture(state.frame, size) && place.left === 0 && place.top === 0 && place.scale === 1
  );
}

/** Whether the picture is no longer where the tool began (moved or scaled): the layer then draws it itself. */
export function isMoved(state: CropState): boolean {
  return state.place.left !== 0 || state.place.top !== 0 || state.place.scale !== 1;
}

/** How far each side of the frame stands from the picture's edge: positive is a margin to draw, negative a part cut off. */
export interface CropMargins {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The margins of `state`: the picture's edge against the frame's, per side. */
export function marginsOf(state: CropState, size: PictureSize): CropMargins {
  const { frame } = state;
  const box = placedBox(state, size);
  return {
    left: box.left - frame.left,
    top: box.top - frame.top,
    right: frame.left + frame.width - (box.left + box.width),
    bottom: frame.top + frame.height - (box.top + box.height),
  };
}

/** What applying does to the picture: a margin is drawn (`grow`), a part is cut off (`cut`), or the picture is scaled. */
export interface CropEffect {
  readonly grow: boolean;
  readonly cut: boolean;
  readonly scaled: boolean;
}

/** What `state` does (see `CropEffect`). */
export function effectOf(state: CropState, size: PictureSize): CropEffect {
  const sides = Object.values(marginsOf(state, size));
  return {
    grow: sides.some((side) => side > 0),
    cut: sides.some((side) => side < 0),
    scaled: state.place.scale !== 1,
  };
}

/**
 * The box the frame's edges may be dragged within: the picture's own box where no model draws margins, else that box and
 * `CROP_GROW_MAX` px more on every side.
 */
function reachOf(state: CropState, view: CropView): CropReach {
  const box = edgesOf(placedBox(state, view.size));
  if (!view.grow) {
    return box;
  }
  return {
    left: box.left - CROP_GROW_MAX,
    top: box.top - CROP_GROW_MAX,
    right: box.right + CROP_GROW_MAX,
    bottom: box.bottom + CROP_GROW_MAX,
  };
}

/** The frame's edges dragged by `grip` (not `move`): they stop at `reachOf`; the picture stays where it is. */
export function dragFrame(
  state: CropState,
  grip: Exclude<CropGrip, 'move'>,
  drag: CropDrag,
  view: CropView,
): CropState {
  return {
    ...state,
    frame: dragCrop(state.frame, grip, { ...drag, reach: reachOf(state, view) }, view.size),
  };
}

/** Where the picture's near edge may stand along one axis: it covers the frame without a margin, else keeps one px under the frame. */
function allowedAt(
  at: number,
  span: { from: number; length: number },
  extent: number,
  grow: boolean,
): number {
  const { from, length } = span;
  if (grow) {
    return clamp(at, from + 1 - extent, from + length - 1);
  }
  return extent >= length ? clamp(at, from + length - extent, from) : from;
}

/** The place of the picture put where the tool allows. */
function placeAllowed(place: PicturePlace, view: CropView, frame: CropRect): PicturePlace {
  const { size, grow } = view;
  const across = { from: frame.left, length: frame.width };
  const down = { from: frame.top, length: frame.height };
  return {
    scale: place.scale,
    left: Math.round(allowedAt(place.left, across, size.width * place.scale, grow)),
    top: Math.round(allowedAt(place.top, down, size.height * place.scale, grow)),
  };
}

/** The picture moved by (`dx`, `dy`) under the frame, which stays: it stops where the frame would be left uncovered (no `grow`). */
export function movePicture(
  state: CropState,
  view: CropView,
  by: { dx: number; dy: number },
): CropState {
  const { place, frame } = state;
  return {
    frame,
    place: placeAllowed(
      { ...place, left: place.left + by.dx, top: place.top + by.dy },
      view,
      frame,
    ),
  };
}

/** The smallest scale the picture may have under the frame: any, but a picture that must cover the frame is not smaller. */
function leastScale(view: CropView, frame: CropRect): number {
  return view.grow
    ? FRAME_CROP_SCALE.min
    : Math.max(
        FRAME_CROP_SCALE.min,
        frame.width / view.size.width,
        frame.height / view.size.height,
      );
}

/**
 * The picture scaled by `factor` under the frame about `about` (the frame's centre by default), within the scales the studio takes. The
 * scale never rounds to 1 by itself: a drag that ends near 1 leaves it as the user left it.
 */
export function scalePicture(
  state: CropState,
  view: CropView,
  factor: number,
  about?: { x: number; y: number },
): CropState {
  const { frame, place } = state;
  const at = about ?? { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
  const least = Math.min(leastScale(view, frame), FRAME_CROP_SCALE.max);
  const scale = clamp(place.scale * factor, least, FRAME_CROP_SCALE.max);
  const ratio = scale / place.scale;
  const moved = {
    scale,
    left: at.x - (at.x - place.left) * ratio,
    top: at.y - (at.y - place.top) * ratio,
  };
  return { frame, place: placeAllowed(moved, view, frame) };
}

/** The picture's own pixels: scaling the picture past them (above 1) draws more pixels than it has. */
export const isEnlarged = (state: CropState): boolean => state.place.scale > 1;

/** The nine places of the old picture on the new canvas (the 3×3 anchor): rows north, middle, south; columns west, centre, east. */
export const CROP_ANCHORS = ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'] as const;

/** One of the nine places. */
export type CropAnchor = (typeof CROP_ANCHORS)[number];

/** Which side of an axis the anchor holds still: `low` (west, north), `high` (east, south) or `mid`. */
function sideOf(anchor: CropAnchor, low: string, high: string): 'low' | 'mid' | 'high' {
  if (anchor.includes(low)) {
    return 'low';
  }
  return anchor.includes(high) ? 'high' : 'mid';
}

/** The frame put inside `box` (no `grow`): not wider or higher than it, and moved in. */
function fitInto(frame: CropRect, box: CropRect): CropRect {
  const width = Math.min(frame.width, box.width);
  const height = Math.min(frame.height, box.height);
  return {
    width,
    height,
    left: clamp(frame.left, box.left, box.left + box.width - width),
    top: clamp(frame.top, box.top, box.top + box.height - height),
  };
}

/** Where a frame's side stands when it becomes `to` long: the side the anchor names stays, the centre shares the change. */
function anchored(from: number, was: number, to: number, side: 'low' | 'mid' | 'high'): number {
  if (side === 'low') {
    return from;
  }
  return side === 'high' ? from + was - to : from - Math.ceil((to - was) / 2);
}

/**
 * The frame made `width` × `height` px: its side the `anchor` names (the old picture's place on the new canvas) stays, so the canvas grows
 * or shrinks to the other sides (the centre shares the change; an odd px goes to the right or the bottom). Without `grow` it stays inside
 * the picture. The picture does not move.
 */
export function typeSize(
  state: CropState,
  view: CropView,
  next: { width: number; height: number },
  anchor: CropAnchor,
): CropState {
  const { frame } = state;
  const width = Math.max(1, Math.round(next.width));
  const height = Math.max(1, Math.round(next.height));
  const placed: CropRect = {
    width,
    height,
    left: anchored(frame.left, frame.width, width, sideOf(anchor, 'w', 'e')),
    top: anchored(frame.top, frame.height, height, sideOf(anchor, 'n', 's')),
  };
  return { ...state, frame: view.grow ? placed : fitInto(placed, placedBox(state, view.size)) };
}

/** What `frames.crop` is asked for a state: the frame's rectangle in the scaled picture's pixels, and the scale (left out at 1 by the caller). */
export function cropAsk(state: CropState): { rect: CropRect; scale: number } {
  const { frame, place } = state;
  return {
    rect: {
      left: frame.left - place.left,
      top: frame.top - place.top,
      width: frame.width,
      height: frame.height,
    },
    scale: place.scale,
  };
}

/** Whether a frame of `size` is past what a model with `limits` draws in one pass (a side or the area): its draw is then scaled down. */
export function pastLimits(size: PictureSize, limits: SizeLimits | undefined): boolean {
  const fitted = fitSizeInto(size, limits);
  return fitted.width !== size.width || fitted.height !== size.height;
}
