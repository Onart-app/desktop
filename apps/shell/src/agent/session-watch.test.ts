import { afterEach, describe, expect, it, vi } from 'vitest';

import { watchSession } from './session-watch.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('watchSession', () => {
  it('wipes while a session lives and once more when it ends, then leaves the rings alone', async () => {
    vi.useFakeTimers();
    let lives = true;
    const wipe = vi.fn();
    const watch = watchSession(() => Promise.resolve(lives), wipe, 1000);

    await vi.advanceTimersByTimeAsync(2000);
    expect(wipe).toHaveBeenCalledTimes(2);

    lives = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(wipe).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(3000);
    expect(wipe).toHaveBeenCalledTimes(3);
    watch.stop();
  });

  it('wipes on a request that finds the session living, and keeps polling after a failed question', async () => {
    vi.useFakeTimers();
    let fail = true;
    const wipe = vi.fn();
    const watch = watchSession(
      () => (fail ? Promise.reject(new Error('down')) : Promise.resolve(true)),
      wipe,
      1000,
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(wipe).not.toHaveBeenCalled();

    fail = false;
    expect(await watch.sessionLives()).toBe(true);
    expect(wipe).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('stops asking after stop', async () => {
    vi.useFakeTimers();
    const ask = vi.fn(() => Promise.resolve(false));
    const watch = watchSession(ask, vi.fn(), 1000);
    watch.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(ask).not.toHaveBeenCalled();
  });
});
