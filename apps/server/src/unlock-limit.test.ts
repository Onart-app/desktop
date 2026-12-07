import { describe, expect, it } from 'vitest';

import { DEFAULT_UNLOCK_LIMITS, makeUnlockLimiter } from './unlock-limit.ts';

const clock = () => {
  const state = { at: 1_000_000 };
  return { state, now: () => new Date(state.at) };
};

describe('the unlock limiter', () => {
  it('gives a few free tries, then a wait that doubles', () => {
    const time = clock();
    const limiter = makeUnlockLimiter(time);
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.failed('a')).toBe(0);
    }
    expect(limiter.waitMs('a')).toBe(0);
    expect(limiter.failed('a')).toBe(10_000);
    expect(limiter.waitMs('a')).toBe(10_000);
    time.state.at += 10_000;
    expect(limiter.waitMs('a')).toBe(0);
    expect(limiter.failed('a')).toBe(20_000);
    time.state.at += 20_000;
    expect(limiter.failed('a')).toBe(40_000);
  });

  it('stops growing at the longest wait', () => {
    const limiter = makeUnlockLimiter(clock());
    let last = 0;
    for (let i = 0; i < 60; i += 1) {
      last = limiter.failed('a');
    }
    expect(last).toBe(DEFAULT_UNLOCK_LIMITS.maxWaitMs);
  });

  it('counts each client alone and forgets a client after a right password', () => {
    const limiter = makeUnlockLimiter(clock());
    for (let i = 0; i < 6; i += 1) {
      limiter.failed('a');
    }
    expect(limiter.waitMs('a')).toBeGreaterThan(0);
    expect(limiter.waitMs('b')).toBe(0);
    limiter.succeeded('a');
    expect(limiter.waitMs('a')).toBe(0);
    expect(limiter.failed('a')).toBe(0);
  });

  it('forgets a quiet client and bounds how many it remembers', () => {
    const time = clock();
    const limiter = makeUnlockLimiter(time, { ...DEFAULT_UNLOCK_LIMITS, maxClients: 3 });
    for (const key of ['a', 'b', 'c', 'd', 'e']) {
      limiter.failed(key);
    }
    // 'a' was pushed out: its count starts again
    for (let i = 0; i < 5; i += 1) {
      limiter.failed('a');
    }
    expect(limiter.waitMs('a')).toBe(0);
    time.state.at += DEFAULT_UNLOCK_LIMITS.forgetAfterMs + 1;
    limiter.failed('z');
    for (let i = 0; i < 5; i += 1) {
      limiter.failed('b');
    }
    expect(limiter.waitMs('b')).toBe(0);
  });
});
