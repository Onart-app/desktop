import { describe, expect, it } from 'vitest';

import { fitted, toImage } from './zoom.ts';

import type { Size, View } from './zoom.ts';

const VIEW: View = { width: 1000, height: 600, insetX: 40, insetY: 20 };
const LANDSCAPE: Size = { width: 2000, height: 1000 };

describe('toImage', () => {
  it('reads a view point as the image pixel under it at any zoom', () => {
    const fit = fitted(LANDSCAPE, VIEW);
    expect(toImage(fit, { x: fit.x, y: fit.y })).toEqual({ x: 0, y: 0 });
    const centre = toImage(fit, { x: VIEW.width / 2, y: VIEW.height / 2 });
    expect(centre.x).toBeCloseTo(1000);
    expect(centre.y).toBeCloseTo(500);
    // 100%: a view px is an image px, shifted by the pan
    expect(toImage({ scale: 1, x: -300, y: -50 }, { x: 10, y: 20 })).toEqual({ x: 310, y: 70 });
    // 1600%: sixteen view px are one image px
    expect(toImage({ scale: 16, x: -160, y: 0 }, { x: 32, y: 8 })).toEqual({ x: 12, y: 0.5 });
  });

  it('is the inverse of where a zoom draws a pixel', () => {
    const pixel = { x: 1234, y: 321 };
    for (const zoom of [
      fitted(LANDSCAPE, VIEW),
      { scale: 1, x: -700, y: -150 },
      { scale: 8, x: -9000, y: -2400 },
    ]) {
      const drawn = { x: zoom.x + pixel.x * zoom.scale, y: zoom.y + pixel.y * zoom.scale };
      const back = toImage(zoom, drawn);
      expect(back.x).toBeCloseTo(pixel.x, 6);
      expect(back.y).toBeCloseTo(pixel.y, 6);
    }
  });
});
