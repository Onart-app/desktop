import { describe, expect, it } from 'vitest';

import { AFFINITY_MAX_WAIT_MS, pickNext } from './scheduling.ts';

import type { Candidate } from './scheduling.ts';

const NOW = Date.parse('2026-10-16T12:00:00.000Z');

const candidate = (seq: number, over: Partial<Candidate> = {}): Candidate => ({
  id: `job_000000000${String(seq)}`,
  priority: 10,
  model: 'a',
  seq,
  createdAtMs: NOW - 1000,
  ...over,
});

describe('pickNext', () => {
  it('has nothing to pick from an empty list', () => {
    expect(pickNext([], new Set(), NOW)).toBeUndefined();
  });

  it('takes the highest priority, then the earliest arrival', () => {
    const picked = pickNext(
      [candidate(1, { priority: 5 }), candidate(3), candidate(2), candidate(4, { priority: 5 })],
      new Set(),
      NOW,
    );

    expect(picked?.seq).toBe(2);
  });

  it('prefers the loaded model among equals, never over a higher priority', () => {
    const loaded = new Set(['b']);

    expect(
      pickNext(
        [candidate(1), candidate(2, { model: 'b' }), candidate(3, { model: 'b' })],
        loaded,
        NOW,
      )?.seq,
    ).toBe(2);
    expect(
      pickNext([candidate(1, { priority: 20 }), candidate(2, { model: 'b' })], loaded, NOW)?.seq,
    ).toBe(1);
  });

  it('stops preferring the loaded model once the oldest equal has waited too long', () => {
    const stale = candidate(1, { createdAtMs: NOW - AFFINITY_MAX_WAIT_MS });

    expect(pickNext([stale, candidate(2, { model: 'b' })], new Set(['b']), NOW)?.seq).toBe(1);
  });
});
