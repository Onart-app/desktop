import { describe, expect, it } from 'vitest';

import { fakeId, fakeJob } from '../../../testing/fake-gallery.ts';
import { pendingEntries, placed } from '../../../entities/frame/index.ts';
import { describeRow } from './queue-labels.ts';
import { buildQueueRows } from './queue-model.ts';

import type { JobRow, QueueRow } from './queue-model.ts';
import type { LlmTask, TurnId } from '@onart/contracts';

const turn = (n: number): TurnId => fakeId('trn', n) as TurnId;
const at = (minute: number): string => `2026-10-17T10:${String(minute).padStart(2, '0')}:00.000Z`;
const job = (turnN: number, state: string, minute: number, extra: Record<string, unknown> = {}) =>
  fakeJob({
    turnId: turn(turnN),
    state,
    createdAt: at(minute),
    ...(promptOf[turnN] === undefined ? {} : { prompt: promptOf[turnN] }),
    ...extra,
  });
const promptOf: Record<number, string> = { 1: 'a fox in snow', 2: 'a cat' };

/** A row that must be a job's. */
const jobRow = (row: QueueRow | null | undefined): JobRow => {
  if (row?.kind !== 'job') {
    throw new Error('expected a job row');
  }
  return row;
};
const jobRows = (rows: QueueRow[]): JobRow[] => rows.map(jobRow);

const task = (n: number, state: LlmTask['state'], over: Partial<LlmTask> = {}): LlmTask => ({
  id: `llm_000000000${String(n)}`,
  kind: 'prompt',
  state,
  label: `call ${String(n)}`,
  author: 'user',
  createdAt: at(n),
  ...(state === 'waiting' ? {} : { startedAt: at(n) }),
  ...over,
});

describe('buildQueueRows', () => {
  it('is empty with no live jobs, and ignores jobs that are over', () => {
    expect(buildQueueRows([])).toEqual({ now: null, next: [] });
    const over = [
      job(1, 'done', 1),
      job(1, 'cancelled', 2),
      job(1, 'failed', 3),
      job(1, 'cached', 4),
    ];
    expect(buildQueueRows(over)).toEqual({ now: null, next: [] });
  });

  it('puts the turn of the running job in «Зараз», with the job’s own prompt', () => {
    const running = job(1, 'running', 1);
    const { now, next } = buildQueueRows([job(2, 'queued', 2), running]);

    expect(now).toMatchObject({ scope: 'now', key: turn(1), prompt: 'a fox in snow', count: 1 });
    expect(jobRows(next).map((row) => row.turnId)).toEqual([turn(2)]);
  });

  it('stands a request in work once: «Зараз» holds all its frames, the running one first, and «Далі» none of them', () => {
    const running = job(1, 'running', 3);
    const waiting = Array.from({ length: 7 }, (_, n) => job(1, 'queued', 4 + n));
    const { now, next } = buildQueueRows([...waiting, running, job(2, 'queued', 2)]);

    expect(jobRow(now)).toMatchObject({ scope: 'now', key: turn(1), count: 8, job: running });
    expect(jobRow(now).jobIds).toEqual([running, ...waiting].map((item) => item.id));
    expect(jobRows(next).map((row) => row.turnId)).toEqual([turn(2)]);
  });

  it('drops a turn from «Далі» once nothing of it waits', () => {
    const { next } = buildQueueRows([job(1, 'running', 1)]);
    expect(next).toEqual([]);
  });

  it('orders «Далі» by priority, then by age', () => {
    const jobs = [
      job(3, 'queued', 5, { priority: 5 }),
      job(2, 'queued', 3, { priority: 10 }),
      job(1, 'queued', 2, { priority: 5 }),
      job(4, 'queued', 4, { priority: 10 }),
    ];
    expect(jobRows(buildQueueRows(jobs).next).map((row) => row.turnId)).toEqual([
      turn(2),
      turn(4),
      turn(1),
      turn(3),
    ]);
  });

  it('shows a waiting-for-GPU job before a queued one of the same turn', () => {
    const { next } = buildQueueRows([job(2, 'queued', 1), job(2, 'waiting_gpu', 2)]);
    expect(jobRow(next[0]).job.state).toBe('waiting_gpu');
  });

  it('takes starting as the job that runs when nothing is running, and running first when both are', () => {
    const starting = job(2, 'starting', 1);
    expect(jobRow(buildQueueRows([starting]).now).job).toBe(starting);
    const running = job(1, 'running', 2);
    expect(jobRow(buildQueueRows([starting, running]).now).job).toBe(running);
  });

  it('has no prompt for a job without one', () => {
    const { now } = buildQueueRows([job(9, 'running', 1)]);
    expect(jobRow(now).prompt).toBeNull();
  });

  it('counts the jobs of every project apart, by turn', () => {
    const other = fakeId('prj', 7);
    const jobs = [
      job(1, 'queued', 1),
      job(2, 'queued', 2, { projectId: other }),
      job(2, 'queued', 2, { projectId: other }),
    ];
    const { next } = buildQueueRows(jobs);
    expect(jobRows(next).map((row) => [row.turnId, row.count, row.job.projectId])).toEqual([
      [turn(1), 1, fakeId('prj', 1)],
      [turn(2), 2, other],
    ]);
  });

  describe('calls to the local LLM', () => {
    it('puts the call that runs or cools down alone in «Зараз» when no frame runs', () => {
      for (const state of ['running', 'releasing'] as const) {
        const { now, next } = buildQueueRows([], [task(1, state)]);
        expect(now).toMatchObject({ kind: 'llm', scope: 'now', key: 'llm_0000000001' });
        expect(next).toEqual([]);
      }
    });

    it('puts a waiting call first in «Далі», in arrival order, before the queued turns', () => {
      const frame = job(1, 'running', 1);
      const jobs = [frame, job(2, 'queued', 2)];
      const { now, next } = buildQueueRows(jobs, [task(1, 'waiting'), task(2, 'waiting')]);

      expect(jobRow(now).job).toBe(frame);
      expect(next.map((row) => [row.kind, row.key])).toEqual([
        ['llm', 'llm_0000000001'],
        ['llm', 'llm_0000000002'],
        ['job', turn(2)],
      ]);
      expect(next.every((row) => row.scope === 'next')).toBe(true);
    });

    it('waits in «Далі» behind the call that runs, which holds «Зараз»', () => {
      const { now, next } = buildQueueRows(
        [job(2, 'queued', 2)],
        [task(1, 'running'), task(2, 'waiting')],
      );
      expect(now).toMatchObject({ kind: 'llm', key: 'llm_0000000001' });
      expect(next.map((row) => row.key)).toEqual(['llm_0000000002', turn(2)]);
    });

    it('keeps a call that holds the lane in the list when a stale event also shows a running frame', () => {
      const { now, next } = buildQueueRows([job(1, 'running', 1)], [task(1, 'running')]);
      expect(now?.kind).toBe('job');
      expect(next.map((row) => row.key)).toEqual(['llm_0000000001']);
    });
  });
});

describe('the count of one request', () => {
  it('is the same on the queue’s row and on the pending tile: the frames it still makes', () => {
    const jobs = [job(1, 'running', 1), job(1, 'queued', 2), job(1, 'queued', 3)];
    // four frames asked, one cancelled before it ran, one done: three are still made, the second in front
    const progress = { turnId: turn(1), total: 4, done: 1, failed: 0, cancelled: 1 };
    const { now } = buildQueueRows(jobs);
    const view = describeRow(jobRow(now), {
      paused: false,
      engineState: 'ready',
      openProjectId: jobs[0]?.projectId ?? null,
      projectName: () => undefined,
      modelName: (id) => id,
      nowMs: 0,
      frozen: false,
      turn: () => progress,
    });
    const [bare] = pendingEntries(jobs, 'all', () => undefined);
    const entry = bare && placed(bare, progress);

    expect(view.count).toMatchObject({ made: progress.done, total: entry?.total });
    expect(entry).toMatchObject({ nth: progress.done + 1, total: 3 });
  });
});
