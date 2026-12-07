import { describe, expect, it } from 'vitest';

import {
  equivalentBase,
  fitSide,
  fitSizeInto,
  followRatio,
  freeSideRange,
  largestAreaSide,
  sideBounds,
  sideRange,
  sizeAtArea,
  tileOf,
} from './size-at-area.ts';

/** Qwen-Image's limits (256..2048). */
const QWEN = { minSide: 256, maxSide: 2048 } as const;

describe('sizeAtArea', () => {
  it('keeps a tile exactly in its ratio at every base', () => {
    for (const base of [400, 640, 900, 1100, 1500]) {
      const { width, height } = sizeAtArea('16:9', base, QWEN);
      expect(width * 9).toBe(height * 16);
    }
  });

  it('reduces a tile by its gcd', () => {
    expect(sizeAtArea('32:18', 1024, QWEN)).toEqual(sizeAtArea('16:9', 1024, QWEN));
  });

  it('keeps k inside the multiples the limits allow', () => {
    // 21:9 = 7:3 at 2048: k = 447 would pass maxSide, so k = floor(2048 / 7) = 292
    expect(sizeAtArea('21:9', 2048, QWEN)).toEqual({ width: 2044, height: 876 });
    // 1:4 at 256: k = 128 would put the short side under minSide, so k = 256
    expect(sizeAtArea('1:4', 256, QWEN)).toEqual({ width: 256, height: 1024 });
  });

  it('takes the round for a tile no k fits', () => {
    // 9:1: k must be ≥ 256 for the short side and ≤ 227 for the long one
    expect(sizeAtArea('9:1', 512, QWEN)).toEqual({ width: 1536, height: 256 });
  });

  it('takes the round for a numeric ratio: the long side rounded, the short one from it', () => {
    expect(sizeAtArea(16 / 9, 1024, QWEN)).toEqual({ width: 1365, height: 768 });
    expect(sizeAtArea(3 / 4, 1000, QWEN)).toEqual({ width: 866, height: 1155 });
    expect(sizeAtArea(1, 1024, QWEN)).toEqual({ width: 1024, height: 1024 });
  });

  it('scales a numeric ratio into the limits as a whole', () => {
    expect(sizeAtArea(21 / 9, 2048, QWEN)).toEqual({ width: 2048, height: 878 });
    expect(sizeAtArea(1 / 20, 1024, QWEN)).toEqual({ width: 256, height: 2048 });
  });

  it('does not clamp without limits', () => {
    expect(sizeAtArea('16:9', 4096)).toEqual({ width: 5456, height: 3069 });
    expect(sizeAtArea(1, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe('equivalentBase', () => {
  it('is the square side of the same pixel count to the nearest 8', () => {
    expect(equivalentBase({ width: 2048, height: 1152 })).toBe(1536);
    expect(equivalentBase({ width: 1360, height: 765 })).toBe(1024);
    expect(equivalentBase({ width: 1, height: 1 })).toBe(8);
  });
});

describe('fitSide and sideBounds', () => {
  it('round to a whole pixel and clamp', () => {
    expect(fitSide(1100.4, QWEN)).toBe(1100);
    expect(fitSide(1100.5, QWEN)).toBe(1101);
    expect(fitSide(10, QWEN)).toBe(256);
    expect(fitSide(9000, QWEN)).toBe(2048);
    expect(sideBounds(QWEN)).toEqual({ min: 256, max: 2048 });
  });
});

describe('sideRange', () => {
  it('is the whole values whose partner stays in the limits', () => {
    expect(sideRange('width', 16 / 9, QWEN)).toEqual({ min: 455, max: 2048 });
    expect(sideRange('height', 16 / 9, QWEN)).toEqual({ min: 256, max: 1152 });
    expect(sideRange('width', 1, QWEN)).toEqual({ min: 256, max: 2048 });
  });

  it('is the whole range for a ratio no value fits', () => {
    expect(sideRange('width', 100, { minSide: 256, maxSide: 512 })).toEqual({ min: 256, max: 512 });
  });
});

describe('followRatio', () => {
  it('keeps the typed side and rounds the partner to a whole pixel', () => {
    expect(followRatio('width', 1920, 16 / 9, QWEN)).toEqual({ width: 1920, height: 1080 });
    expect(followRatio('width', 400, 4 / 3, QWEN)).toEqual({ width: 400, height: 300 });
    expect(followRatio('width', 401, 4 / 3, QWEN)).toEqual({ width: 401, height: 301 });
    expect(followRatio('height', 1081, 16 / 9, QWEN)).toEqual({ width: 1922, height: 1081 });
  });

  it('keeps the typed side inside the range its partner allows', () => {
    expect(followRatio('width', 5000, 1, QWEN)).toEqual({ width: 2048, height: 2048 });
    expect(followRatio('width', 300, 16 / 9, QWEN)).toEqual({ width: 455, height: 256 });
    expect(followRatio('height', 2000, 16 / 9, QWEN)).toEqual({ width: 2048, height: 1152 });
  });
});

describe('tileOf', () => {
  it('lights the tile whose ratio the whole pixels round to', () => {
    const tiles = ['16:9', '4:3', '1:1', '3:4', '9:16'];
    expect(tileOf({ width: 1920, height: 1080 }, tiles, QWEN)).toBe('16:9');
    expect(tileOf({ width: 1366, height: 768 }, tiles, QWEN)).toBe('16:9');
    expect(tileOf({ width: 1365, height: 768 }, tiles, QWEN)).toBe('16:9');
    expect(tileOf({ width: 1360, height: 765 }, tiles, QWEN)).toBe('16:9');
    expect(tileOf({ width: 400, height: 300 }, tiles, QWEN)).toBe('4:3');
    expect(tileOf({ width: 1024, height: 704 }, tiles, QWEN)).toBeUndefined();
  });
});

/** Qwen-Image 2.1's limits: the longest side of its makers' presets and the largest area among them. */
const QWEN_AREA = { minSide: 256, maxSide: 2752, maxPixels: 4_300_800 } as const;

describe('a model with a pixel count of its own', () => {
  it('lays Деталь (the largest area side, 2064) on each tile, the long side or the area bounding it', () => {
    expect(largestAreaSide(QWEN_AREA)).toBe(2073);
    expect(sizeAtArea('16:9', 2064, QWEN_AREA)).toEqual({ width: 2752, height: 1548 });
    expect(sizeAtArea('4:3', 2064, QWEN_AREA)).toEqual({ width: 2384, height: 1788 });
    expect(sizeAtArea('3:2', 2064, QWEN_AREA)).toEqual({ width: 2529, height: 1686 });
    expect(sizeAtArea('1:1', 2064, QWEN_AREA)).toEqual({ width: 2064, height: 2064 });
  });

  it('scales a base past the area down in the exact ratio, and a numeric ratio never passes it', () => {
    expect(sizeAtArea('1:1', 4096, QWEN_AREA)).toEqual({ width: 2073, height: 2073 });
    const round = sizeAtArea(16 / 9, 4096, QWEN_AREA);
    expect(round.width * round.height).toBeLessThanOrEqual(4_300_800);
    expect(round.width).toBeLessThanOrEqual(2752);
  });

  it('ends a locked slider where the partner and the area still hold, an unlocked one where the area leaves room', () => {
    expect(sideRange('width', 1, QWEN_AREA)).toEqual({ min: 256, max: 2073 });
    expect(sideRange('width', 16 / 9, QWEN_AREA).max).toBe(2752);
    expect(freeSideRange(2048, QWEN_AREA)).toEqual({ min: 256, max: 2100 });
    expect(freeSideRange(1000, QWEN_AREA).max).toBe(2752);
  });

  it('fits a size past the bounds in with its shape kept, and leaves one inside as it is', () => {
    expect(fitSizeInto({ width: 4096, height: 2304 }, QWEN_AREA)).toEqual({
      width: 2752,
      height: 1548,
    });
    expect(fitSizeInto({ width: 2752, height: 2752 }, QWEN_AREA)).toEqual({
      width: 2073,
      height: 2073,
    });
    expect(fitSizeInto({ width: 1360, height: 765 }, QWEN_AREA)).toEqual({
      width: 1360,
      height: 765,
    });
  });
});
