import { AREA_MIN } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { drawAreaOutline, OUTLINE_RGB, outlineWidthOf } from './area-outline.ts';

const SIZE = 24;

/** A grey picture and a mask whose area is the square `from..to` (inclusive) on both axes. */
const scene = (from: number, to: number) => {
  const rgb = new Uint8Array(SIZE * SIZE * 3).fill(120);
  const red = new Uint8Array(SIZE * SIZE);
  for (let y = from; y <= to; y += 1) {
    for (let x = from; x <= to; x += 1) {
      red[y * SIZE + x] = 255;
    }
  }
  return { rgb, red };
};

const isRedAt = (rgb: Uint8Array, x: number, y: number): boolean => {
  const at = (y * SIZE + x) * 3;
  return OUTLINE_RGB.every((value, channel) => rgb[at + channel] === value);
};

describe('drawAreaOutline', () => {
  it('draws red only along the inside of the area’s edge, within the line’s width', () => {
    const { rgb, red } = scene(6, 17);
    drawAreaOutline(rgb, red, { width: SIZE, height: SIZE, lineWidth: 2 });

    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const inside = (red[y * SIZE + x] ?? 0) >= AREA_MIN;
        const depth = Math.min(x - 6, 17 - x, y - 6, 17 - y);
        expect(isRedAt(rgb, x, y), `pixel ${String(x)},${String(y)}`).toBe(inside && depth < 2);
      }
    }
  });

  it('draws no line where the area meets the picture’s own edge', () => {
    const { rgb, red } = scene(0, 11);
    drawAreaOutline(rgb, red, { width: SIZE, height: SIZE, lineWidth: 2 });

    expect(isRedAt(rgb, 0, 5)).toBe(false);
    expect(isRedAt(rgb, 5, 0)).toBe(false);
    expect(isRedAt(rgb, 11, 5)).toBe(true);
  });

  it('leaves a picture with no area as it is', () => {
    const { rgb } = scene(6, 17);
    const before = Uint8Array.from(rgb);
    drawAreaOutline(rgb, new Uint8Array(SIZE * SIZE), { width: SIZE, height: SIZE, lineWidth: 2 });
    expect(rgb).toEqual(before);
  });

  it('makes the line thicker for a bigger picture, never under two pixels', () => {
    expect(outlineWidthOf(100, 80)).toBe(2);
    expect(outlineWidthOf(1024, 768)).toBeGreaterThan(outlineWidthOf(256, 256));
  });
});
