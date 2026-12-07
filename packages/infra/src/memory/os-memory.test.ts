import { describe, expect, it } from 'vitest';

import { makeOsMemoryProbe } from './os-memory.ts';

const GIB = 1024 ** 3;

describe('makeOsMemoryProbe', () => {
  it('reads total and free memory in whole megabytes', () => {
    const probe = makeOsMemoryProbe({ total: () => 64 * GIB, free: () => 24.5 * GIB });
    expect(probe.read()).toEqual({ totalMb: 65_536, freeMb: 25_088 });
  });

  it('asks the OS afresh on every read', () => {
    let free = 10 * GIB;
    const probe = makeOsMemoryProbe({ total: () => 16 * GIB, free: () => free });
    expect(probe.read()?.freeMb).toBe(10_240);
    free = 2 * GIB;
    expect(probe.read()?.freeMb).toBe(2048);
  });

  it('gives no reading for a total that is zero or a figure that is not a number', () => {
    expect(makeOsMemoryProbe({ total: () => 0, free: () => 0 }).read()).toBeNull();
    expect(makeOsMemoryProbe({ total: () => Number.NaN, free: () => 1 }).read()).toBeNull();
    expect(makeOsMemoryProbe({ total: () => 8 * GIB, free: () => -1 }).read()).toBeNull();
  });

  it('never reports more free than total', () => {
    expect(makeOsMemoryProbe({ total: () => 8 * GIB, free: () => 9 * GIB }).read()).toEqual({
      totalMb: 8192,
      freeMb: 8192,
    });
  });

  it('reads this machine with the real OS functions', () => {
    const reading = makeOsMemoryProbe().read();
    expect(reading?.totalMb).toBeGreaterThan(0);
    expect(reading?.freeMb).toBeLessThanOrEqual(reading?.totalMb ?? 0);
  });
});
