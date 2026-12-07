import { describe, expect, it } from 'vitest';

import {
  ASPECT_PRESETS,
  followRatio,
  profileSize,
  ratioOfAspect,
  sideBounds,
  sideRange,
  tileOf,
} from '@onart/contracts';

import {
  currentSize,
  heldRatio,
  moveSide,
  pressTile,
  resetSize,
  setLocked,
  sizeOnLongSide,
} from './size.ts';

import type { SizeContext, SizeState } from './size.ts';

const LIMITS = { minSide: 256, maxSide: 2048 };
const CONTEXT: SizeContext = { limits: LIMITS, longSide: 1024 };

const state = (over: Partial<SizeState> = {}): SizeState => ({ ...resetSize('1:1'), ...over });

describe('the limits', () => {
  it('bounds a side by the limits alone, with no grid', () => {
    expect(sideBounds(LIMITS)).toEqual({ min: 256, max: 2048 });
    expect(sideBounds({ minSide: 100, maxSide: 1000 })).toEqual({ min: 100, max: 1000 });
  });

  it('spans the sliders from the smallest side to a model’s own end, and a held size reaches it', () => {
    const wide = { minSide: 256, maxSide: 3072 };
    expect(sideBounds(wide)).toEqual({ min: 256, max: 3072 });
    expect(sideRange('width', 1, wide)).toEqual({ min: 256, max: 3072 });
    expect(profileSize('1:1', 3072, wide)).toEqual({ width: 3072, height: 3072 });
  });

  it('reads a ratio, and takes 1 for anything else', () => {
    expect(ratioOfAspect('16:9')).toBeCloseTo(1.7778, 4);
    expect(ratioOfAspect('wide')).toBe(1);
    expect(ratioOfAspect('0:5')).toBe(1);
  });
});

describe('profileSize', () => {
  it("lays a tile's exact ratio at the «Розмір»'s pixel count, in whole pixels", () => {
    expect(profileSize('1:1', 1024, LIMITS)).toEqual({ width: 1024, height: 1024 });
    expect(profileSize('16:9', 1024, LIMITS)).toEqual({ width: 1360, height: 765 });
    expect(profileSize('16:9', 768, LIMITS)).toEqual({ width: 1024, height: 576 });
    expect(profileSize('9:16', 1024, LIMITS)).toEqual({ width: 765, height: 1360 });
    expect(profileSize('3:4', 2048, LIMITS)).toEqual({ width: 1536, height: 2048 });
    expect(profileSize('21:9', 1024, LIMITS)).toEqual({ width: 1561, height: 669 });
  });

  it('scales a size the limits do not allow as a whole, and bends only what cannot fit', () => {
    expect(profileSize('1:1', 4096, LIMITS)).toEqual({ width: 2048, height: 2048 });
    expect(profileSize('16:9', 2048, LIMITS)).toEqual({ width: 2048, height: 1152 });
    expect(profileSize('9:1', 512, LIMITS)).toEqual({ width: 1536, height: 256 });
  });
});

describe('locked proportions', () => {
  it('limits a slider to the values whose partner side stays inside', () => {
    expect(sideRange('width', 16 / 9, LIMITS)).toEqual({ min: 455, max: 2048 });
    expect(sideRange('height', 16 / 9, LIMITS)).toEqual({ min: 256, max: 1152 });
    expect(sideRange('width', 1, LIMITS)).toEqual({ min: 256, max: 2048 });
  });

  it('gives a ratio no value can keep the whole range', () => {
    expect(sideRange('width', 100, { minSide: 256, maxSide: 512 })).toEqual({
      min: 256,
      max: 512,
    });
  });

  it('keeps the typed side as typed and moves the other to the nearest whole pixel', () => {
    expect(followRatio('width', 1100, 16 / 9, LIMITS)).toEqual({ width: 1100, height: 619 });
    expect(followRatio('height', 600, 16 / 9, LIMITS)).toEqual({ width: 1067, height: 600 });
    expect(followRatio('width', 1200, 1, LIMITS)).toEqual({ width: 1200, height: 1200 });
    expect(followRatio('width', 1920, 16 / 9, LIMITS)).toEqual({ width: 1920, height: 1080 });
    expect(followRatio('width', 400, 4 / 3, LIMITS)).toEqual({ width: 400, height: 300 });
    expect(followRatio('width', 401, 4 / 3, LIMITS)).toEqual({ width: 401, height: 301 });
  });

  it('moves a locked slider by the tile ratio and forgets the size when it lands on the own one', () => {
    const moved = moveSide(state({ aspect: '16:9' }), CONTEXT, 'width', 1280);
    expect(moved).toMatchObject({
      aspect: '16:9',
      locked: true,
      size: { width: 1280, height: 720 },
    });
    expect(currentSize(moved, CONTEXT)).toEqual({ width: 1280, height: 720 });

    const back = moveSide(moved, CONTEXT, 'width', 1360);
    expect(back.size).toBeNull();
    expect(currentSize(back, CONTEXT)).toEqual({ width: 1360, height: 765 });
  });

  it('holds the ratio of a custom size without drifting', () => {
    const custom = state({ size: { width: 1024, height: 704 }, ratio: 1024 / 704 });
    expect(heldRatio(custom)).toBeCloseTo(1.4545, 4);
    const up = moveSide(custom, CONTEXT, 'width', 1280);
    expect(up.size).toEqual({ width: 1280, height: 880 });
    expect(up.ratio).toBe(custom.ratio);
    expect(moveSide(up, CONTEXT, 'width', 1024).size).toEqual({ width: 1024, height: 704 });
  });
});

describe('unlocked sides', () => {
  const free = state({ locked: false });

  it('moves one side and leaves the other, in whole pixels inside the limits', () => {
    expect(moveSide(free, CONTEXT, 'width', 1300).size).toEqual({ width: 1300, height: 1024 });
    expect(moveSide(free, CONTEXT, 'height', 100).size).toEqual({ width: 1024, height: 256 });
    expect(moveSide(free, CONTEXT, 'width', 9000).size).toEqual({ width: 2048, height: 1024 });
  });

  it('is the profile size again when both sides come back to it', () => {
    const wide = moveSide(free, CONTEXT, 'width', 1536);
    expect(moveSide(wide, CONTEXT, 'width', 1024).size).toBeNull();
  });
});

describe('a model with a pixel count of its own (Qwen-Image 2.1: 2752 a side, 4 300 800 px)', () => {
  const area: SizeContext = {
    limits: { minSide: 256, maxSide: 2752, maxPixels: 4_300_800 },
    longSide: 2064,
  };

  it('shows a draft past the bounds fitted into them, the shape kept', () => {
    const held = state({ aspect: '16:9', size: { width: 4096, height: 2304 }, long: true });
    expect(currentSize(held, area)).toEqual({ width: 2752, height: 1548 });
  });

  it('lets an unlocked side reach what the pixels leave beside its partner', () => {
    const free = state({ locked: false, size: { width: 2048, height: 2048 } });
    expect(moveSide(free, area, 'width', 2752).size).toEqual({ width: 2100, height: 2048 });
  });

  it('holds a locked square to the largest side its area allows', () => {
    expect(moveSide(state(), area, 'width', 2752).size).toEqual({ width: 2073, height: 2073 });
  });
});

describe('the lock button', () => {
  it('unlocking keeps the size and frees the sides', () => {
    const moved = moveSide(state({ aspect: '16:9' }), CONTEXT, 'width', 1280);
    const free = setLocked(moved, CONTEXT, [...ASPECT_PRESETS], false);
    expect(free).toMatchObject({ locked: false, size: { width: 1280, height: 720 } });
  });

  it('finds the tile whose proportions the sizes have', () => {
    expect(tileOf({ width: 1920, height: 1080 }, [...ASPECT_PRESETS], LIMITS)).toBe('16:9');
    // the rounding of whole pixels decides, from either side
    expect(tileOf({ width: 1366, height: 768 }, [...ASPECT_PRESETS], LIMITS)).toBe('16:9');
    expect(tileOf({ width: 1365, height: 768 }, [...ASPECT_PRESETS], LIMITS)).toBe('16:9');
    expect(tileOf({ width: 1024, height: 1024 }, [...ASPECT_PRESETS], LIMITS)).toBe('1:1');
    expect(tileOf({ width: 1024, height: 704 }, [...ASPECT_PRESETS], LIMITS)).toBeUndefined();
  });

  it('locking at sizes that match a tile makes it the format again', () => {
    const free = state({ aspect: '1:1', locked: false, size: { width: 1920, height: 1080 } });
    const locked = setLocked(free, CONTEXT, [...ASPECT_PRESETS], true);
    expect(locked).toMatchObject({ aspect: '16:9', locked: true, ratio: null });
    expect(locked.size).toEqual({ width: 1920, height: 1080 });
  });

  it('locking at the own size of a tile leaves no explicit size', () => {
    const free = state({ aspect: '16:9', locked: false, size: { width: 1360, height: 765 } });
    expect(setLocked(free, CONTEXT, [...ASPECT_PRESETS], true).size).toBeNull();
    expect(setLocked(state({ locked: false }), CONTEXT, [...ASPECT_PRESETS], true)).toEqual(
      state(),
    );
  });

  it('locking at sizes no tile has holds their own ratio', () => {
    const free = state({ locked: false, size: { width: 1024, height: 704 } });
    const locked = setLocked(free, CONTEXT, [...ASPECT_PRESETS], true);
    expect(locked).toMatchObject({ locked: true, size: { width: 1024, height: 704 } });
    expect(locked.ratio).toBeCloseTo(1.4545, 4);
  });
});

describe('a ratio change', () => {
  const tile = (aspect: string, over: Partial<SizeState> = {}) => state({ aspect, ...over });
  const sized = (aspect: string, width: number, height: number) =>
    tile(aspect, { size: { width, height }, long: true });

  it('lays a shape on a long side: the long side as asked, the short side rounded and bounded', () => {
    expect(sizeOnLongSide(16 / 9, 2048, LIMITS)).toEqual({ width: 2048, height: 1152 });
    expect(sizeOnLongSide(9 / 16, 2048, LIMITS)).toEqual({ width: 1152, height: 2048 });
    expect(sizeOnLongSide(1, 1000, LIMITS)).toEqual({ width: 1000, height: 1000 });
    expect(sizeOnLongSide(4 / 3, 1921, LIMITS)).toEqual({ width: 1921, height: 1441 });
    // the short side is held at the model's minimum, never the long side moved
    expect(sizeOnLongSide(9, 512, LIMITS)).toEqual({ width: 512, height: 256 });
    expect(sizeOnLongSide(1, 9000, LIMITS)).toEqual({ width: 2048, height: 2048 });
  });

  it('works from the long side of the sliders in a wide frame too, and from a free or held custom size', () => {
    expect(currentSize(pressTile(sized('16:9', 1408, 800), CONTEXT, '1:1'), CONTEXT)).toEqual({
      width: 1408,
      height: 1408,
    });
    const free = tile('1:1', { locked: false, long: true, size: { width: 640, height: 1280 } });
    expect(currentSize(pressTile(free, CONTEXT, '4:3'), CONTEXT)).toEqual({
      width: 1280,
      height: 960,
    });
    const held = tile('1:1', { long: true, size: { width: 1024, height: 704 }, ratio: 1024 / 704 });
    expect(pressTile(held, CONTEXT, '1:1')).toMatchObject({ ratio: null, locked: true });
  });

  it('writes nothing into the base: it keeps the scale the profile or a frame brought, and a size on the profile own side settles', () => {
    const scaled = pressTile(tile('16:9', { base: 512 }), CONTEXT, '1:1');
    expect(scaled).toMatchObject({ aspect: '1:1', base: 512, size: null, locked: true });
    expect(currentSize(scaled, CONTEXT)).toEqual({ width: 512, height: 512 });
    expect(pressTile(tile('1:1', { base: 1024 }), CONTEXT, '4:3').base).toBeNull();
    // the sliders' 1024 × 1024 are the tile's own at the profile: a ratio change from them leaves no explicit size
    expect(pressTile(sized('16:9', 1024, 1024), CONTEXT, '1:1').size).toBeNull();
  });

  it('leaves the base alone while no slider set it: tile → tile → tile is the profile own each time', () => {
    const wide = pressTile(state(), CONTEXT, '16:9');
    expect(currentSize(wide, CONTEXT)).toEqual({ width: 1360, height: 765 });
    const square = pressTile(wide, CONTEXT, '1:1');
    expect(square).toEqual(state());
    expect(currentSize(square, CONTEXT)).toEqual({ width: 1024, height: 1024 });
  });

  it('keeps the long side from a slider that landed on the profile own size: no seam at 1024', () => {
    for (const long of [1024, 1056, 1280]) {
      const set = moveSide(state(), CONTEXT, 'width', long);
      expect(set.long).toBe(true);
      const wide = pressTile(set, CONTEXT, '16:9');
      expect(wide.long).toBe(true);
      expect(currentSize(wide, CONTEXT).width).toBe(long);
    }
    // the landing on the own size leaves no explicit size, the measure is state all the same
    expect(moveSide(state(), CONTEXT, 'width', 1024)).toMatchObject({ size: null, long: true });
    expect(currentSize(pressTile(state(), CONTEXT, '16:9'), CONTEXT)).toEqual({
      width: 1360,
      height: 765,
    });
  });

  it('a ratio change neither sets nor returns the measure, and writes no base', () => {
    for (const long of [false, true]) {
      const pressed = pressTile(tile('16:9', { base: 512, long }), CONTEXT, '4:3');
      expect(pressed).toMatchObject({ long, base: 512 });
    }
    expect(resetSize('1:1').long).toBe(false);
  });

  it('forgets the «Розмір» when a slider takes over the pixels', () => {
    const moved = moveSide(tile('16:9', { base: 512 }), CONTEXT, 'width', 1280);
    expect(moved.base).toBeNull();
    expect(moved.size).toEqual({ width: 1280, height: 720 });
  });
});
