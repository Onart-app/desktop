import { describe, expect, it } from 'vitest';

import { CANVAS_OVERLAP, planCrop } from './crop-plan.ts';

const PICTURE = { width: 768, height: 1024 };

describe('planCrop', () => {
  it('lays a grown canvas around the picture and keeps it less the overlap on each side that grew', () => {
    const plan = planCrop(PICTURE, { left: -66, top: -38, width: 900, height: 1100 });

    expect(plan.grows).toBe(true);
    expect(plan.visible).toEqual({ left: 0, top: 0, width: 768, height: 1024 });
    expect(plan.margins).toEqual({ left: 66, top: 38, right: 66, bottom: 38 });
    expect(plan.keep).toEqual({
      left: 66 + CANVAS_OVERLAP,
      top: 38 + CANVAS_OVERLAP,
      width: 768 - 2 * CANVAS_OVERLAP,
      height: 1024 - 2 * CANVAS_OVERLAP,
    });
  });

  it('cuts the side the rectangle goes inside and grows the other, the overlap only on the grown one', () => {
    const plan = planCrop(PICTURE, { left: 100, top: 0, width: 800, height: 1024 });

    expect(plan.visible).toEqual({ left: 100, top: 0, width: 668, height: 1024 });
    expect(plan.margins).toEqual({ left: 0, top: 0, right: 132, bottom: 0 });
    expect(plan.keep).toEqual({ left: 0, top: 0, width: 668 - CANVAS_OVERLAP, height: 1024 });
  });

  it('is a plain cut inside the picture, and a resample with its enlargement for a scale', () => {
    const cut = planCrop(PICTURE, { left: 10, top: 10, width: 100, height: 100 });
    const enlarged = planCrop(PICTURE, { left: 0, top: 0, width: 1536, height: 2048 }, 2);
    const shrunk = planCrop(PICTURE, { left: 0, top: 0, width: 384, height: 512 }, 0.5);

    expect(cut).toMatchObject({ grows: false, resampled: false, pastNative: false });
    expect(enlarged).toMatchObject({ grows: false, resampled: true, pastNative: true });
    expect(enlarged.scaled).toEqual({ width: 1536, height: 2048 });
    expect(shrunk).toMatchObject({ grows: false, resampled: true, pastNative: false });
  });

  it('refuses a rectangle with no pixel of the picture, in the scaled picture’s size', () => {
    expect(() => planCrop(PICTURE, { left: 768, top: 0, width: 10, height: 10 })).toThrow(
      expect.objectContaining({ details: { reason: 'outside', width: 768, height: 1024 } }),
    );
    expect(() => planCrop(PICTURE, { left: -20, top: 0, width: 20, height: 10 })).toThrow(
      expect.objectContaining({ details: { reason: 'outside', width: 768, height: 1024 } }),
    );
  });
});
