import { AREA_MIN, DETAIL_MARGIN_MIN } from '@onart/contracts';

import type { DetailBox } from '@onart/contracts';

/** One channel of a mask picture as a reader hands it over: one byte a pixel, `width` × `height`, row by row. */
export interface ChannelPixels {
  readonly width: number;
  readonly height: number;
  readonly values: Uint8Array;
}

/** The bounds of one connected area: its first and last column and row. */
interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The pixels around `index` that count as its neighbours in the area (up, down, left, right). */
const neighbours = (
  index: number,
  x: number,
  y: number,
  { width, height }: ChannelPixels,
): number[] => [
  ...(x > 0 ? [index - 1] : []),
  ...(x < width - 1 ? [index + 1] : []),
  ...(y > 0 ? [index - width] : []),
  ...(y < height - 1 ? [index + width] : []),
];

/**
 * The bounds of the area that holds the painted pixel `start`, every pixel of it marked in `seen`: a flood over the four
 * neighbours, with a stack that holds each pixel at most once.
 */
function floodBounds(
  pixels: ChannelPixels,
  seen: Uint8Array,
  start: number,
  stack: Int32Array,
): Bounds {
  const { width, values } = pixels;
  const bounds: Bounds = {
    left: start % width,
    right: start % width,
    top: Math.floor(start / width),
    bottom: Math.floor(start / width),
  };
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  while (top > 0) {
    const index = stack[--top] ?? 0;
    const x = index % width;
    const y = Math.floor(index / width);
    bounds.left = Math.min(bounds.left, x);
    bounds.right = Math.max(bounds.right, x);
    bounds.top = Math.min(bounds.top, y);
    bounds.bottom = Math.max(bounds.bottom, y);
    for (const next of neighbours(index, x, y, pixels)) {
      if (seen[next] === 0 && (values[next] ?? 0) >= AREA_MIN) {
        seen[next] = 1;
        stack[top++] = next;
      }
    }
  }
  return bounds;
}

/**
 * An area's bounds grown on every side by half its long side (at least `DETAIL_MARGIN_MIN`), clamped to the frame, with the bounds
 * themselves beside it: a small subject fills about half of its crop.
 */
function boxOf(bounds: Bounds, frame: { width: number; height: number }): DetailBox {
  const width = bounds.right - bounds.left + 1;
  const height = bounds.bottom - bounds.top + 1;
  const side = Math.max(DETAIL_MARGIN_MIN, Math.ceil(Math.max(width, height) / 2));
  const x = Math.max(0, bounds.left - side);
  const y = Math.max(0, bounds.top - side);
  return {
    x,
    y,
    width: Math.min(frame.width, bounds.right + 1 + side) - x,
    height: Math.min(frame.height, bounds.bottom + 1 + side) - y,
    bounds: { x: bounds.left, y: bounds.top, width, height },
  };
}

/**
 * The boxes of the painted areas of a mask channel, in reading order of each area's first pixel: an area is a connected run of
 * pixels at or above `AREA_MIN`; its box is its bounds grown on every side by half its long side, at least 16 px, clamped to the frame,
 * and it carries the bounds.
 * Pure: the caller reads the channel's pixels.
 */
export function detailBoxes(pixels: ChannelPixels): DetailBox[] {
  const seen = new Uint8Array(pixels.values.length);
  const stack = new Int32Array(pixels.values.length);
  const boxes: DetailBox[] = [];
  pixels.values.forEach((value, index) => {
    if (value >= AREA_MIN && seen[index] === 0) {
      boxes.push(boxOf(floodBounds(pixels, seen, index, stack), pixels));
    }
  });
  return boxes;
}

/**
 * The short side of the smallest painted area of a mask channel, in px (an area's own bounds, before any margin); `undefined` when the
 * channel holds none. What the feather of the edit and remove passes is sized by.
 */
export function smallestSide(pixels: ChannelPixels): number | undefined {
  const sides = detailBoxes(pixels).map(({ bounds, width, height }) => {
    const own = bounds ?? { width, height };
    return Math.min(own.width, own.height);
  });
  return sides.reduce<number | undefined>(
    (least, side) => (least === undefined ? side : Math.min(least, side)),
    undefined,
  );
}
