import { describe, expect, it } from 'vitest';

import {
  POSTCARD_HOLD,
  POSTCARD_MOVE,
  POSTCARD_STEP,
  postcardFrame,
  postcardLoop,
} from './postcard-timeline.ts';

const COUNT = 5;

describe('postcardFrame', () => {
  it('holds each picture for six seconds before the next one grows in', () => {
    expect(POSTCARD_HOLD).toBe(6000);
    const held = postcardFrame(POSTCARD_HOLD - 1, COUNT);
    expect(held.layers).toHaveLength(1);
    expect(held.layers[0]?.index).toBe(0);
    const moving = postcardFrame(POSTCARD_HOLD + POSTCARD_MOVE / 2, COUNT);
    expect(moving.layers.map((layer) => layer.index)).toEqual([0, 1]);
  });

  it('grows the next picture from inside the O outward, past its edge a hair and back to it', () => {
    const grows = (at: number): number =>
      postcardFrame(POSTCARD_HOLD + at, COUNT).layers[1]?.grow ?? 0;
    expect(grows(0)).toBeCloseTo(0.6, 6);
    expect(grows(1200)).toBeCloseTo(1.02, 6);
    expect(grows(POSTCARD_MOVE)).toBeLessThan(1.02);
    expect(postcardFrame(POSTCARD_STEP, COUNT).layers).toHaveLength(1);
    expect(postcardFrame(POSTCARD_STEP, COUNT).layers[0]?.index).toBe(1);
  });

  it('turns through any count of pictures and loops without a seam', () => {
    for (const count of [1, 2, 23]) {
      const loop = postcardLoop(count);
      expect(postcardFrame(7123.5, count)).toEqual(postcardFrame(7123.5 + loop, count));
      expect(postcardFrame(-POSTCARD_STEP, count)).toEqual(
        postcardFrame(loop - POSTCARD_STEP, count),
      );
    }
    // the last picture gives way to the first
    const last = postcardFrame(POSTCARD_STEP * (COUNT - 1) + POSTCARD_HOLD + 1, COUNT);
    expect(last.layers.map((layer) => layer.index)).toEqual([COUNT - 1, 0]);
  });

  it('shows the first picture still when reduced motion is asked, and nothing for no pictures', () => {
    const still = postcardFrame(12_345, COUNT, true);
    expect(still).toEqual(postcardFrame(0, COUNT, true));
    expect(still.layers).toEqual([{ index: 0, scale: 1, drift: 0, grow: 1 }]);
    expect(postcardFrame(12_345, 0).layers).toEqual([]);
  });
});
