import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { job } from '../testing/fixtures.ts';
import { createProgress, summarizeJobs } from './progress.ts';

import type { ProgressUpdate } from './progress.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const setup = () => {
  const sent: ProgressUpdate[] = [];
  const progress = createProgress({
    send: (update) => void sent.push(update),
    heartbeatMs: 15_000,
  });
  return { sent, progress };
};

describe('summarizeJobs', () => {
  it('names the turn, how many are done and the job that runs', () => {
    const jobs = [
      job({ id: 'job_aaaaaaaaaa', state: 'done' }),
      job({
        id: 'job_bbbbbbbbbb',
        state: 'running',
        progress: { phase: 'running', step: 12, steps: 30 },
      }),
    ];
    expect(summarizeJobs('trn_0123456789', jobs)).toBe(
      'trn_0123456789 1/2 done; job_bbbbbbbbbb running 12/30',
    );
  });

  it('counts failures and cancellations and names no job once all ended', () => {
    const jobs = [job({ state: 'failed' }), job({ state: 'cancelled' }), job({ state: 'cached' })];
    expect(summarizeJobs('trn_0123456789', jobs)).toBe(
      'trn_0123456789 1/3 done, 1 failed, 1 cancelled',
    );
  });
});

describe('createProgress', () => {
  it('sends the turn at the first poll and again only when the summary changed', () => {
    const { sent, progress } = setup();
    progress.onJobs('trn_0123456789', [job({ state: 'queued' })]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.message).toMatch(/^trn_0123456789 0\/1 done/);
    vi.advanceTimersByTime(1000);
    progress.onJobs('trn_0123456789', [job({ state: 'queued' })]);
    expect(sent).toHaveLength(1);
    progress.onJobs('trn_0123456789', [job({ state: 'done' })]);
    expect(sent).toHaveLength(2);
    progress.stop();
  });

  it('beats every 15 s with the last message, and progress only grows, with no total', () => {
    const { sent, progress } = setup();
    progress.report("waiting for the user's picks since seq 41");
    vi.advanceTimersByTime(15_000);
    vi.advanceTimersByTime(15_000);
    expect(sent.map((update) => update.message)).toEqual(Array(3).fill(sent[0]?.message));
    const values = sent.map((update) => update.progress);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(new Set(values).size).toBe(3);
    expect(values[1]).toBeCloseTo(15, 2);
    expect(sent.every((update) => !('total' in update))).toBe(true);
    progress.stop();
  });

  it('raises progress by a millisecond when two messages share one', () => {
    const { sent, progress } = setup();
    progress.report('one');
    progress.report('two');
    progress.report('three');
    const [a, b, c] = sent.map((update) => update.progress);
    expect(b).toBeGreaterThan(a ?? 0);
    expect(c).toBeGreaterThan(b ?? 0);
    progress.stop();
  });

  it('clears its timer on stop and sends nothing afterwards', () => {
    const { sent, progress } = setup();
    progress.report('one');
    progress.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    progress.report('two');
    expect(sent).toHaveLength(1);
  });

  it('starts no timer for a call that never reports', () => {
    const { progress } = setup();
    expect(vi.getTimerCount()).toBe(0);
    progress.stop();
  });

  it('survives a sink that fails', async () => {
    const send = vi.fn(() => Promise.reject(new Error('closed')));
    const progress = createProgress({ send });
    progress.report('one');
    await vi.advanceTimersByTimeAsync(1);
    progress.stop();
    // the failed send was tried once and left no unhandled rejection behind (vitest fails the run on one)
    expect(send).toHaveBeenCalledTimes(1);
  });
});
