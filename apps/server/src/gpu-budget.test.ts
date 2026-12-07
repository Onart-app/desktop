import { describe, expect, it } from 'vitest';

import { diffusionCardOf, trackGpu } from './gpu-budget.ts';

import type { GpuStatus } from '@onart/contracts';

const gpu = (totalMb: number): GpuStatus => ({
  name: 'GPU',
  totalMb,
  freeMb: totalMb,
  foreign: [],
});

describe('trackGpu', () => {
  it('knows nothing before a good reading, passes readings through, and keeps the last good total over a failed one', async () => {
    let next: GpuStatus | null = null;
    const tracked = trackGpu({ read: () => Promise.resolve(next) });
    expect(tracked.lastGoodMb()).toBeNull();
    expect(await tracked.probe.read()).toBeNull();
    expect(tracked.lastGoodMb()).toBeNull();
    next = gpu(12_288);
    expect(await tracked.probe.read()).toEqual(gpu(12_288));
    expect(tracked.lastGoodMb()).toBe(12_288);
    next = null;
    expect(await tracked.probe.read()).toBeNull();
    expect(tracked.lastGoodMb()).toBe(12_288);
    next = gpu(0);
    await tracked.probe.read();
    expect(tracked.lastGoodMb()).toBe(12_288);
    next = gpu(8192);
    await tracked.probe.read();
    expect(tracked.lastGoodMb()).toBe(8192);
  });

  it('judges the card the engine runs on, never a sum, and keeps that card’s last good total over a failed reading', async () => {
    let next: GpuStatus | null = {
      ...gpu(24_576),
      cards: [
        { index: 0, name: 'A', totalMb: 24_576, freeMb: 20_000 },
        { index: 1, name: 'B', totalMb: 12_288, freeMb: 10_000 },
      ],
    };
    let card = 1;
    const tracked = trackGpu({ read: () => Promise.resolve(next) }, () => card);

    expect(await tracked.probe.read()).toMatchObject({
      name: 'B',
      totalMb: 12_288,
      freeMb: 10_000,
    });
    next = null;
    expect(await tracked.probe.read()).toBeNull();
    expect(tracked.lastGoodMb()).toBe(12_288);
    // a card the reading does not list leaves the reading as it is
    next = { ...gpu(24_576), cards: [{ index: 0, name: 'A', totalMb: 24_576, freeMb: 1 }] };
    card = 2;
    expect((await tracked.probe.read())?.name).toBe('GPU');
  });

  it('reads the engine’s card from the user’s --cuda-device, card 0 by default', () => {
    expect(diffusionCardOf(['--lowvram'])).toBe(0);
    expect(diffusionCardOf(['--cuda-device', '1,0'])).toBe(1);
    expect(diffusionCardOf(['--lowvram', '--cuda-device=1'])).toBe(1);
    expect(diffusionCardOf(['--cuda-device', 'x'])).toBe(0);
  });
});
