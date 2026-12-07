import { describe, expect, it } from 'vitest';

import { IDLE_CHECK_MS, watchIdle } from './idle-guard.ts';
import { fakeClock } from './testing/fakes-clock.ts';

const MINUTE = 60_000;

describe('watchIdle', () => {
  it('fires once when the idle time has passed since the start', () => {
    const clock = fakeClock();
    let fired = 0;
    watchIdle({ clock, idleMs: 5 * MINUTE, lastRequestAt: () => 0, onIdle: () => (fired += 1) });
    clock.advance(4 * MINUTE);
    expect(fired).toBe(0);
    clock.advance(2 * MINUTE);
    expect(fired).toBe(1);
    clock.advance(60 * MINUTE);
    expect(fired).toBe(1);
  });

  it('counts from the last request when that is later than the start', () => {
    const clock = fakeClock();
    let last = 0;
    let fired = 0;
    watchIdle({ clock, idleMs: 5 * MINUTE, lastRequestAt: () => last, onIdle: () => (fired += 1) });
    clock.advance(4 * MINUTE);
    last = clock.now();
    clock.advance(4 * MINUTE);
    expect(fired).toBe(0);
    clock.advance(2 * MINUTE);
    expect(fired).toBe(1);
  });

  it('is stopped by the function it returns', () => {
    const clock = fakeClock();
    let fired = 0;
    const stop = watchIdle({
      clock,
      idleMs: MINUTE,
      lastRequestAt: () => 0,
      onIdle: () => (fired += 1),
    });
    stop();
    clock.advance(10 * MINUTE);
    expect(fired).toBe(0);
  });

  it('looks often enough for a short limit', () => {
    const clock = fakeClock();
    let fired = 0;
    watchIdle({ clock, idleMs: 2000, lastRequestAt: () => 0, onIdle: () => (fired += 1) });
    clock.advance(2000);
    expect(fired).toBe(1);
    expect(IDLE_CHECK_MS).toBeGreaterThan(2000);
  });
});
