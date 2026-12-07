import { afterEach, describe, expect, it, vi } from 'vitest';

import { createRing } from './ring.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('ring', () => {
  it('numbers entries and answers what is newer than `since`', async () => {
    const ring = createRing<{ n: number }>(10, () => 5);
    ring.push({ n: 1 });
    ring.push({ n: 2 });
    const slice = await ring.since(1);
    expect(slice).toEqual({ seq: 2, gap: false, items: [{ n: 2, seq: 2, ts: 5 }] });
    expect(ring.last()).toBe(2);
  });

  it('drops the oldest past the cap and says so with `gap`', async () => {
    const ring = createRing<{ n: number }>(3);
    for (let n = 1; n <= 5; n += 1) ring.push({ n });
    const slice = await ring.since(0);
    expect(slice.items.map((item) => item.seq)).toEqual([3, 4, 5]);
    expect(slice.gap).toBe(true);
    expect((await ring.since(2)).gap).toBe(false);
  });

  it('forgets its entries on clear and goes on numbering', async () => {
    const ring = createRing<{ n: number }>(10);
    ring.push({ n: 1 });
    ring.push({ n: 2 });
    ring.clear();
    expect(await ring.since(0)).toEqual({ seq: 2, gap: false, items: [] });
    expect(ring.push({ n: 3 })).toBe(3);
  });

  it('long-polls: wakes on a push, and gives up with an empty slice at the timeout', async () => {
    vi.useFakeTimers();
    const ring = createRing<{ n: number }>(10);
    const woken = ring.since(0, 5000);
    ring.push({ n: 1 });
    expect((await woken).items).toHaveLength(1);

    const quiet = ring.since(1, 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await quiet).items).toEqual([]);
  });

  it('caps a wait at 30 s and `dispose` wakes every waiter', async () => {
    vi.useFakeTimers();
    const ring = createRing<{ n: number }>(10);
    const waiting = ring.since(0, 10 * 60_000);
    let done = false;
    void waiting.then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(done).toBe(false);
    ring.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });
});
