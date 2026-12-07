import { describe, expect, it } from 'vitest';

import { allSettledBounded } from './settled.ts';

describe('allSettledBounded', () => {
  it('never runs more than the limit at once, and keeps the items’ order and each failure', async () => {
    let running = 0;
    let most = 0;
    const results = await allSettledBounded([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      running += 1;
      most = Math.max(most, running);
      // let the other workers start before this one settles
      await Promise.resolve();
      await Promise.resolve();
      running -= 1;
      if (item === 4) {
        throw new Error('four');
      }
      return item * 10;
    });
    expect(most).toBe(3);
    expect(results.map((one) => (one.status === 'fulfilled' ? one.value : 'failed'))).toEqual([
      10,
      20,
      30,
      'failed',
      50,
      60,
      70,
    ]);
  });
});
