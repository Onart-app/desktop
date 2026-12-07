import { describe, expect, it } from 'vitest';

import { randomSeeds } from './random-seeds.ts';

describe('randomSeeds', () => {
  it('gives non-negative 31-bit integers that differ', () => {
    const seeds = Array.from({ length: 200 }, () => randomSeeds.next());

    expect(seeds.every((seed) => Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31)).toBe(true);
    expect(new Set(seeds).size).toBeGreaterThan(190);
  });
});
