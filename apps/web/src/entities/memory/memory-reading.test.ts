import { describe, expect, it } from 'vitest';

import { fakeMemory } from '../../testing/fake-memory.ts';
import { keepFigures, NO_FIGURES } from './memory-view.ts';

describe('the figures the window keeps', () => {
  const gpu = {
    totalMb: 24_576,
    freeMb: 4000,
    utilizationPct: 12,
    onartMb: 1000,
    othersMb: 19_000,
    foreign: [],
    holders: [],
  };
  const ram = {
    totalMb: 65_536,
    freeMb: 30_000,
    onartMb: 0,
    modelsMb: 0,
    othersMb: 0,
    unclaimedMb: 0,
    oursFrom: 'models' as const,
    holders: [],
    processes: [],
    others: [],
  };
  const read = fakeMemory({ gpu, ram, cpuLoadPct: 9, at: '2026-10-24T14:03:00.000Z' });

  it('keeps the GPU, the RAM and the percents of the last reading when the probe is stale, and says when it was fresh', () => {
    const first = keepFigures(NO_FIGURES, read);
    const stale = keepFigures(first.kept, {
      ...read,
      fresh: false,
      gpu: null,
      ram: null,
      cpuLoadPct: null,
      at: '2026-10-24T14:09:00.000Z',
    });
    expect(stale.memory.gpu).toEqual(gpu);
    expect(stale.memory.ram).toEqual(ram);
    expect(stale.memory.cpuLoadPct).toBe(9);
    expect(stale.kept.freshAt).toBe('2026-10-24T14:03:00.000Z');
  });

  it('keeps the last load percent when a reading comes without one, until a new one comes', () => {
    const first = keepFigures(NO_FIGURES, read);
    const bare = keepFigures(first.kept, {
      ...read,
      gpu: { ...gpu, utilizationPct: null },
      cpuLoadPct: null,
    });
    expect([bare.memory.gpu?.utilizationPct, bare.memory.cpuLoadPct]).toEqual([12, 9]);
    const next = keepFigures(bare.kept, {
      ...read,
      gpu: { ...gpu, utilizationPct: 40 },
      cpuLoadPct: 31,
    });
    expect([next.memory.gpu?.utilizationPct, next.memory.cpuLoadPct]).toEqual([40, 31]);
  });

  it('does not invent a GPU for a fresh reading that has none', () => {
    const first = keepFigures(NO_FIGURES, read);
    expect(keepFigures(first.kept, { ...read, gpu: null }).memory.gpu).toBeNull();
  });
});
