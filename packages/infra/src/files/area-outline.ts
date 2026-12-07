/**
 * The painted area's contour for the prompt helper's eyes: pure pixel work on a decoded picture, so the line can be checked
 * without an image library. The mask's convention is the studio's one: red at or above `AREA_MIN` is the area, anything lower is kept.
 */
import { AREA_MIN } from '@onart/contracts';

/** The line's colour: pure red, the one marker colour the helper is told about. */
export const OUTLINE_RGB = [255, 0, 0] as const;

/** The picture's long side per pixel of the line: a 1024 px picture gets a 3 px line, a small one at least 2. */
const LINE_SIDE_PER_PIXEL = 340;

/** The line's width in pixels for a picture of `width` x `height`: it keeps its look when the helper's picture is shrunk. */
export const outlineWidthOf = (width: number, height: number): number =>
  Math.max(2, Math.round(Math.max(width, height) / LINE_SIDE_PER_PIXEL));

/**
 * Whether a pixel at `index` has a pixel that is not in the area within `reach` along one axis (`step` between neighbours, `count`
 * of them in the line); the edge of the picture counts as the area, so an area touching it gets no line there.
 */
const outsideNear = (
  outside: Uint8Array,
  index: number,
  {
    step,
    position,
    count,
    reach,
  }: { step: number; position: number; count: number; reach: number },
): boolean => {
  for (
    let at = Math.max(0, position - reach);
    at <= Math.min(count - 1, position + reach);
    at += 1
  ) {
    if (outside[index + (at - position) * step] === 1) {
      return true;
    }
  }
  return false;
};

/**
 * Draws the area's contour in red onto `rgb` (3 bytes a pixel, `width` x `height`), in place: the pixels of the area that lie within
 * `lineWidth` pixels of what is not the area, a marker line along the inside of its edge. `red` is the mask's red channel at the same
 * size, one byte a pixel. A picture without an area (no pixel at or above `AREA_MIN`) is left as it is.
 */
export const drawAreaOutline = (
  rgb: Uint8Array,
  red: Uint8Array,
  { width, height, lineWidth }: { width: number; height: number; lineWidth: number },
): void => {
  const outside = Uint8Array.from(red, (value) => (value < AREA_MIN ? 1 : 0));
  const reach = lineWidth;
  // one axis at a time: `near` marks the pixels with a non-area pixel in the same row within reach, then the columns of that
  const near = new Uint8Array(outside.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      near[index] = outsideNear(outside, index, { step: 1, position: x, count: width, reach })
        ? 1
        : 0;
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (
        outside[index] === 0 &&
        outsideNear(near, index, { step: width, position: y, count: height, reach })
      ) {
        rgb.set(OUTLINE_RGB, index * 3);
      }
    }
  }
};
