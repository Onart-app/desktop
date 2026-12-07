import { describe, expect, it } from 'vitest';

import { sliderSpan } from './size-control.ts';

import type { SizeContext } from './size.ts';

/** Qwen-Image 2.1: 2752 a side, 4 300 800 px. */
const QWEN: SizeContext = {
  limits: { minSide: 256, maxSide: 2752, maxPixels: 4_300_800 },
  longSide: 2064,
};

describe('the width slider of a model with a pixel count of its own', () => {
  it('ends, unlocked beside a 2048 height, where the pixels leave room', () => {
    expect(sliderSpan('width', QWEN, null, 2048)).toEqual({ min: 256, max: 2100, step: 1 });
  });

  it('ends, locked at 1:1, at the largest square', () => {
    expect(sliderSpan('width', QWEN, 1, 2048).max).toBe(2073);
  });

  it('ends, locked at 16:9, at the longest side, the area still holding', () => {
    expect(sliderSpan('width', QWEN, 16 / 9, 1080).max).toBe(2752);
  });
});
