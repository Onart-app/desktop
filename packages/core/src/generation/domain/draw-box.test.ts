import { describe, expect, it } from 'vitest';

import { drawBox } from './draw-box.ts';

describe('drawBox', () => {
  it('is none when both sides are on the grid', () => {
    expect(drawBox({ width: 1920, height: 1088 }, 16)).toBeUndefined();
    expect(drawBox({ width: 512, height: 512 }, 64)).toBeUndefined();
  });

  it('covers an off-grid frame with the smallest grid box and centres it', () => {
    expect(drawBox({ width: 1920, height: 1080 }, 16)).toEqual({
      width: 1920,
      height: 1088,
      left: 0,
      top: 4,
    });
    expect(drawBox({ width: 400, height: 300 }, 64)).toEqual({
      width: 448,
      height: 320,
      left: 24,
      top: 10,
    });
  });

  it('leaves the extra row or column of an odd excess at the bottom and the right', () => {
    expect(drawBox({ width: 1360, height: 765 }, 16)).toEqual({
      width: 1360,
      height: 768,
      left: 0,
      top: 1,
    });
  });
});
