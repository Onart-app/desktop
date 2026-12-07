import { describe, expect, it } from 'vitest';

import { fitTier, ramSpillMb, VRAM_RESERVE_MB } from './fit.ts';

// A 12 GiB card (budget 10752) and 64 GB of RAM (spill 32768, its half).
const GPU = 12288;
const RAM = 65536;
const BUDGET = GPU - VRAM_RESERVE_MB;
const SPILL = RAM / 2;

describe('fitTier', () => {
  it.each([
    ['a model well inside the budget', 4813, 'full'],
    ['exactly the budget', BUDGET, 'full'],
    ['one MiB over the budget', BUDGET + 1, 'partial'],
    ['exactly the budget plus the RAM spill', BUDGET + SPILL, 'partial'],
    ['one MiB beyond the spill', BUDGET + SPILL + 1, 'none'],
    ['a model that needs nothing (a CPU run)', 0, 'full'],
  ] as const)('%s is %s', (_name, needMb, tier) => {
    expect(fitTier({ needMb, gpuTotalMb: GPU, ramTotalMb: RAM })).toBe(tier);
  });

  it('halves the RAM for the spill, with no fixed cap', () => {
    const edge = (ramTotalMb: number) => BUDGET + ramTotalMb / 2;
    expect(fitTier({ needMb: edge(16384), gpuTotalMb: GPU, ramTotalMb: 16384 })).toBe('partial');
    expect(fitTier({ needMb: edge(16384) + 1, gpuTotalMb: GPU, ramTotalMb: 16384 })).toBe('none');
    // 128 GB of RAM counts as 64 GiB of room.
    expect(ramSpillMb(131072)).toBe(65536);
    expect(fitTier({ needMb: BUDGET + 65536, gpuTotalMb: GPU, ramTotalMb: 131072 })).toBe(
      'partial',
    );
    expect(fitTier({ needMb: BUDGET + 65537, gpuTotalMb: GPU, ramTotalMb: 131072 })).toBe('none');
  });

  it('counts a missing or empty RAM reading as no spill room', () => {
    for (const ramTotalMb of [null, undefined, 0, Number.NaN]) {
      expect(fitTier({ needMb: BUDGET, gpuTotalMb: GPU, ramTotalMb })).toBe('full');
      expect(fitTier({ needMb: BUDGET + 1, gpuTotalMb: GPU, ramTotalMb })).toBe('none');
    }
  });

  it('cannot judge without a GPU reading or a size', () => {
    for (const gpuTotalMb of [null, undefined, 0, -1, Number.NaN]) {
      expect(fitTier({ needMb: 1000, gpuTotalMb, ramTotalMb: RAM })).toBe('unknown');
    }
    for (const needMb of [null, undefined, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(fitTier({ needMb, gpuTotalMb: GPU, ramTotalMb: RAM })).toBe('unknown');
    }
  });

  it('treats a GPU smaller than the reserve as having no budget', () => {
    expect(fitTier({ needMb: 100, gpuTotalMb: 1024, ramTotalMb: RAM })).toBe('partial');
    expect(fitTier({ needMb: 100, gpuTotalMb: 1024, ramTotalMb: 0 })).toBe('none');
  });
});
