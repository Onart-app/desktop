import { describe, expect, it } from 'vitest';

import { mapLimit, once } from './pool.ts';

describe('mapLimit', () => {
  it('keeps the items’ order whatever the order they finish in', async () => {
    const releases: (() => void)[] = [];

    const run = mapLimit(
      ['a', 'b'],
      2,
      (item) =>
        new Promise<string>((resolve) => {
          releases.unshift(() => {
            resolve(item);
          });
        }),
    );
    for (const release of releases) {
      release();
    }

    expect(await run).toEqual(['a', 'b']);
  });

  it('takes no more items once one has rejected, and rethrows that error', async () => {
    const started: number[] = [];
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const run = mapLimit([0, 1, 2, 3], 2, async (item) => {
      started.push(item);
      if (item === 0) {
        await held;
        return item;
      }
      throw new Error('rate limited');
    });
    await expect(run).rejects.toThrow('rate limited');
    release();
    await held;
    await Promise.resolve();

    expect(started).toEqual([0, 1]);
  });
});

describe('once', () => {
  it('shares the run in flight by key and starts afresh after it settles', async () => {
    const runs = new Map<string, Promise<number>>();
    let started = 0;
    const start = (): Promise<number> => Promise.resolve((started += 1));

    const [first, second] = await Promise.all([once(runs, 'k', start), once(runs, 'k', start)]);
    const third = await once(runs, 'k', start);

    expect([first, second, third]).toEqual([1, 1, 2]);
    expect(runs.size).toBe(0);
  });
});
