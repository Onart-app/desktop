import { fitTier, VRAM_RESERVE_MB } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fitCard } from './fit-card.ts';

import type { FitCard } from './fit-card.ts';

/** A 24GB card and 64GB of RAM: the card's budget is 23 040, the RAM's spill room half of 65 536. */
const PC = { gpuTotalMb: 24_576, ramMb: 65_536 };
const BUDGET = 24_576 - VRAM_RESERVE_MB;
const ROOM = 32_768;

/** The stretches of each bar, in MiB: what is not the model's, its need, what is free. */
const stretches = (card: FitCard | undefined) =>
  card?.bars.map((bar) => [bar.kind, bar.others, bar.need, bar.free]);

describe('fitCard', () => {
  it('draws the need on the card, then on the RAM, then the shortfall, from the figures the judgement compared', () => {
    // fits the card: the RAM stays whole
    const fast = fitCard('full', { needMb: 14_540, ...PC });
    expect(stretches(fast)).toEqual([
      ['vram', VRAM_RESERVE_MB, 14_540, BUDGET - 14_540],
      ['ram', ROOM, 0, ROOM],
    ]);
    expect(fast?.short).toBeUndefined();
    // spills into the RAM: the card is full, the RAM holds the rest
    const slow = fitCard('partial', { needMb: 24_000, ...PC });
    expect(stretches(slow)).toEqual([
      ['vram', VRAM_RESERVE_MB, BUDGET, 0],
      ['ram', ROOM, 24_000 - BUDGET, ROOM - (24_000 - BUDGET)],
    ]);
    expect(slow?.short).toBeUndefined();
    // fits neither: both are full and the shortfall is what the half of the RAM could not take
    const heavy = fitCard('none', { needMb: 60_000, ...PC });
    expect(stretches(heavy)).toEqual([
      ['vram', VRAM_RESERVE_MB, BUDGET, 0],
      ['ram', ROOM, ROOM, 0],
    ]);
    expect(heavy?.short?.mb).toBe(60_000 - BUDGET - ROOM);
  });

  it('draws bars that agree with contracts’ tier for every need, since both read one split', () => {
    for (const needMb of [0, BUDGET, BUDGET + 1, BUDGET + ROOM, BUDGET + ROOM + 1, 90_000]) {
      const tier = fitTier({ needMb, gpuTotalMb: PC.gpuTotalMb, ramTotalMb: PC.ramMb });
      const card = fitCard(tier, { needMb, ...PC });
      const ramNeed = card?.bars.find((bar) => bar.kind === 'ram')?.need ?? 0;
      expect(ramNeed > 0).toBe(tier === 'partial' || tier === 'none');
      expect(card?.short !== undefined).toBe(tier === 'none');
    }
  });

  it('draws nothing when the need or the card is not known, and no RAM bar without a RAM reading', () => {
    expect(fitCard('unknown', { needMb: 1000, ...PC })).toBeUndefined();
    expect(fitCard('full', { needMb: undefined, ...PC })).toBeUndefined();
    expect(fitCard('full', { needMb: 1000, gpuTotalMb: null, ramMb: 65_536 })).toBeUndefined();
    const noRam = fitCard('none', { needMb: 30_000, gpuTotalMb: 24_576, ramMb: null });
    expect(noRam?.bars.map((bar) => bar.kind)).toEqual(['vram']);
    expect(noRam?.short?.mb).toBe(30_000 - BUDGET);
    // a need of nothing fits with the whole budget free
    expect(stretches(fitCard('full', { needMb: 0, ...PC }))).toEqual([
      ['vram', VRAM_RESERVE_MB, 0, BUDGET],
      ['ram', ROOM, 0, ROOM],
    ]);
  });
});
