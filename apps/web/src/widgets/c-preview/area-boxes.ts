import { dragCrop, gripAt } from '../../shared/lib/index.ts';

import type { CropGrip, CropRect, Point } from '../../shared/lib/index.ts';
import type { LayoutBox } from '@onart/contracts';

/** Where a box stands on the frame: fractions of its width and height, from its top left corner. */
export type BoxPlace = Pick<LayoutBox, 'x' | 'y' | 'w' | 'h'>;

/** A frame's pixel size. */
interface FrameSize {
  readonly width: number;
  readonly height: number;
}

/** The colours a box's thing may take: the swatches of its card (a box has none until one is picked). */
export const BOX_COLOURS = ['#e6b422', '#20b2aa', '#e5533d'] as const;

/** The box's place as a rectangle in px of the frame (the unit the crop rectangle's drag works in). */
const rectOf = (box: BoxPlace, size: FrameSize): CropRect => ({
  left: box.x * size.width,
  top: box.y * size.height,
  width: box.w * size.width,
  height: box.h * size.height,
});

/** A rectangle in px of the frame as a box's place. */
const placeOf = (rect: CropRect, size: FrameSize): BoxPlace => ({
  x: rect.left / size.width,
  y: rect.top / size.height,
  w: rect.width / size.width,
  h: rect.height / size.height,
});

const within = (value: number, max: number): number => Math.min(max, Math.max(0, value));

/**
 * The box a drag from `from` to `to` (px of the frame) draws, kept on the frame; none while it is smaller than `floor` px on a side (a press
 * that hardly moved draws nothing).
 */
export function drawnPlace(
  from: Point,
  to: Point,
  size: FrameSize,
  floor: number,
): BoxPlace | undefined {
  const left = within(Math.min(from.x, to.x), size.width);
  const right = within(Math.max(from.x, to.x), size.width);
  const top = within(Math.min(from.y, to.y), size.height);
  const bottom = within(Math.max(from.y, to.y), size.height);
  const rect = { left, top, width: right - left, height: bottom - top };
  return rect.width < floor || rect.height < floor ? undefined : placeOf(rect, size);
}

/** The place `box` takes when `grip` is dragged `by` px of the frame: a handle moves its edges, `move` the whole box; it stays on the frame. */
export function draggedPlace(
  box: BoxPlace,
  grip: CropGrip,
  by: { dx: number; dy: number },
  size: FrameSize,
): BoxPlace {
  return placeOf(dragCrop(rectOf(box, size), grip, by, size), size);
}

/** The box a press at `point` (px of the frame) grabs and by what part. */
interface BoxGrab {
  index: number;
  grip: CropGrip;
}

/**
 * The box a press at `point` grabs, `reach` px of the frame being how far from a handle or an edge still counts: an edge or corner of any box
 * first (the newest on top), else the inside of the newest box that holds the point.
 */
export function grabAt(
  boxes: readonly BoxPlace[],
  point: Point,
  reach: number,
  size: FrameSize,
): BoxGrab | undefined {
  const grabs = boxes
    .map((box, index) => ({ index, grip: gripAt(rectOf(box, size), point, reach) }))
    .reverse();
  const found =
    grabs.find((grab) => grab.grip !== undefined && grab.grip !== 'move') ??
    grabs.find((grab) => grab.grip === 'move');
  return found?.grip === undefined ? undefined : { index: found.index, grip: found.grip };
}

/** The boxes that say something: a box with no words tells the model nothing and is left out, the others go with their words trimmed. */
export const spokenBoxes = (boxes: readonly LayoutBox[]): LayoutBox[] =>
  boxes.flatMap((box) => (box.words.trim() === '' ? [] : [{ ...box, words: box.words.trim() }]));
