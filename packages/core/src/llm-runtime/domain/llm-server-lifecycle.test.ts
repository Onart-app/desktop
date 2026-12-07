import { describe, expect, it } from 'vitest';

import {
  CRASH_LIMIT,
  CRASH_WINDOW_MS,
  nextServerState,
  readyTimeoutMs,
  recordCrash,
} from './llm-server-lifecycle.ts';

describe('nextServerState', () => {
  it('walks the state table: each state and event lands where the table says', () => {
    for (const [from, event, to] of [
      ['stopped', 'queue', 'waiting'],
      ['stopped', 'spawn', 'starting'],
      ['waiting', 'spawn', 'starting'],
      ['starting', 'ready', 'ready'],
      ['starting', 'fail', 'failed'],
      ['starting', 'stop', 'stopped'],
      ['ready', 'exit', 'stopped'],
      ['ready', 'stop', 'stopped'],
      ['ready', 'halt', 'stopping'],
      ['stopping', 'stop', 'stopped'],
      ['stopping', 'exit', 'stopped'],
      ['stopped', 'fail', 'failed'],
      ['failed', 'reset', 'stopped'],
      ['failed', 'queue', 'waiting'],
      ['stopped', 'no-model', 'no-model'],
      ['stopped', 'no-engine', 'no-engine'],
      ['no-model', 'reset', 'stopped'],
      ['no-engine', 'reset', 'stopped'],
    ] as const) {
      expect(nextServerState(from, event), `${from} on ${event}`).toBe(to);
    }
  });

  it('keeps failed sticky: only a reset or a queued retry leaves it', () => {
    for (const event of ['spawn', 'ready', 'exit', 'stop', 'fail'] as const) {
      expect(nextServerState('failed', event)).toBe('failed');
    }
  });

  it('ignores an event its state does not know', () => {
    expect(nextServerState('ready', 'ready')).toBe('ready');
    expect(nextServerState('stopped', 'ready')).toBe('stopped');
    expect(nextServerState('no-model', 'spawn')).toBe('no-model');
  });
});

describe('recordCrash', () => {
  it('lets two crashes pass and fails on the third inside ten minutes', () => {
    const first = recordCrash([], 0);
    expect(first).toEqual({ crashes: [0], tooMany: false });
    const second = recordCrash(first.crashes, 60_000);
    expect(second.tooMany).toBe(false);
    const third = recordCrash(second.crashes, 120_000);
    expect(third).toEqual({ crashes: [0, 60_000, 120_000], tooMany: true });
    expect(CRASH_LIMIT).toBe(3);
  });

  it('forgets a crash older than the window', () => {
    const old = recordCrash(recordCrash([], 0).crashes, 100_000).crashes;
    const later = recordCrash(old, CRASH_WINDOW_MS);
    // the crash at 0 is exactly one window old; the one at 100 s is still inside
    expect(later).toEqual({ crashes: [100_000, CRASH_WINDOW_MS], tooMany: false });
  });
});

describe('readyTimeoutMs', () => {
  it('is 30 s plus 10 s per GiB', () => {
    expect(readyTimeoutMs(0)).toBe(30_000);
    expect(readyTimeoutMs(1024 ** 3)).toBe(40_000);
    expect(readyTimeoutMs(4.5 * 1024 ** 3)).toBe(75_000);
  });
});
