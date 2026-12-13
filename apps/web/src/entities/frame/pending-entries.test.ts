import { framesOf } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { jobStateWord } from './job-labels.ts';
import { fakeId, fakeJob } from '../../testing/fake-gallery.ts';
import { pendingEntries, placed, requestPlace } from './pending-entries.ts';

import type { JobSettled, QueueTurnProgress, TurnId, TurnSummary } from '@onart/contracts';

/** What core settled for a job: a 3:2 landscape unless said otherwise. */
const settledOf = (width = 1536, height = 1024): JobSettled => ({
  profile: 'standard',
  width,
  height,
  steps: 25,
  cfg: 2.5,
  loras: [],
});

/** A request as `turns.list` summarises it. */
const summaryOf = (id: string): TurnSummary =>
  ({
    id,
    kind: 'generate',
    author: 'user',
    createdAt: '2026-10-17T10:00:00.000Z',
    prompt: `prompt of ${id}`,
    profile: 'standard',
    model: 'stub',
    mode: 'txt2img',
    count: 1,
  }) as TurnSummary;

describe('pendingEntries', () => {
  const noTurn = () => undefined;
  const turnId = (n: number) => fakeId('trn', 100 + n);

  it('lays the tiles right to left in the order the queue runs them: the running request last', () => {
    const queuedOld = fakeJob({
      turnId: turnId(1),
      state: 'queued',
      createdAt: '2026-10-17T10:00:00.000Z',
    });
    const queuedNew = fakeJob({
      turnId: turnId(2),
      state: 'queued',
      createdAt: '2026-10-17T10:05:00.000Z',
    });
    const running = fakeJob({
      turnId: turnId(3),
      state: 'running',
      progress: { phase: 'running', step: 5, steps: 20 },
      settled: settledOf(),
    });
    const done = fakeJob({ turnId: turnId(4), state: 'done' });
    const entries = pendingEntries([queuedNew, done, queuedOld, running], 'all', noTurn);
    expect(entries.map((e) => e.id)).toEqual([queuedNew.id, queuedOld.id, running.id]);
    expect(entries[2]).toMatchObject({
      progress: 0.25,
      state: 'running',
      aspect: 1.5,
      turnId: running.turnId,
    });
    expect(entries[0]?.progress).toBeNull();
  });

  it('stacks the jobs of one request in one tile: the one in front, the rest as «more»', () => {
    const waiting = [1, 2, 3].map(() => fakeJob({ turnId: turnId(1), state: 'queued' }));
    const other = fakeJob({ turnId: turnId(2), state: 'queued' });
    const running = fakeJob({ turnId: turnId(1), state: 'running' });
    const entries = pendingEntries([other, ...waiting, running], 'all', noTurn);

    // request 1 runs first, so it is the last tile; request 2 waits and stands left of it
    expect(entries.map((e) => [e.turnId, e.id, e.more])).toEqual([
      [turnId(2), other.id, 0],
      [turnId(1), running.id, 3],
    ]);
    expect(entries[1]).toMatchObject({ key: `all:${turnId(1)}`, seed: running.seed });
  });

  it('shows the next frame in front when the one in front is done, under the same key', () => {
    const [first, second] = [fakeJob({ turnId: turnId(1) }), fakeJob({ turnId: turnId(1) })];
    const before = pendingEntries([{ ...first, state: 'running' }, second], 'all', noTurn);
    const after = pendingEntries([second], 'all', noTurn);

    expect(before[0]).toMatchObject({ id: first.id, more: 1 });
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: second.id, more: 0, key: before[0]?.key });
    expect(pendingEntries([], 'all', noTurn)).toEqual([]);
  });

  it('shapes the stack as core sized its frames, a square while that is unknown, and says the parameters core settled', () => {
    const settled = settledOf(576, 1024);
    const job = fakeJob({ turnId: turnId(1), state: 'queued', settled });
    const bare = fakeJob({ turnId: turnId(2), state: 'queued' });
    const [known, unknown] = pendingEntries([bare, job], 'all', noTurn);

    expect(unknown).toMatchObject({ aspect: 1, settled: null });
    expect(known).toMatchObject({ aspect: 576 / 1024, settled, model: job.model, seed: job.seed });
  });

  it('keeps a procedure’s mode and the size core settled for its output, and no parameters to say', () => {
    const upscale = fakeJob({
      turnId: turnId(1),
      state: 'queued',
      mode: 'upscale',
      sourceFrameId: 'frm_0000000001',
      settled: settledOf(2048, 2048),
    });
    const [entry] = pendingEntries([upscale], 'all', noTurn);
    expect(entry).toMatchObject({
      settled: null,
      procedure: { mode: 'upscale', size: { width: 2048, height: 2048 } },
    });
    const [plain] = pendingEntries(
      [fakeJob({ turnId: turnId(2), state: 'queued' })],
      'all',
      noTurn,
    );
    expect(plain?.procedure).toBeUndefined();
  });

  it('keeps the whole prompt of the request when `turns.list` has it, else the job line; a procedure has no parameters to say', () => {
    const job = fakeJob({
      turnId: turnId(1),
      state: 'queued',
      prompt: 'a fox…',
      settled: settledOf(),
    });
    const upscale = fakeJob({
      turnId: turnId(2),
      state: 'queued',
      settled: settledOf(2048, 1536),
      sourceFrameId: fakeId('frm', 5),
    });
    const turn = summaryOf(turnId(1));
    const entries = pendingEntries([upscale, job], 'all', (id) =>
      id === turnId(1) ? turn : undefined,
    );
    const [unknown] = pendingEntries([job], 'all', noTurn);

    expect(entries.find((e) => e.id === job.id)?.prompt).toBe(turn.prompt);
    expect(unknown?.prompt).toBe('a fox…');
    // the procedure's steps and strength are a stub's: no hint, but its frames' shape is known
    expect(entries.find((e) => e.id === upscale.id)).toMatchObject({
      settled: null,
      aspect: 4 / 3,
    });
  });

  it('runs the higher priority first and, inside one request, by the job place in it', () => {
    const agent = fakeJob({
      turnId: turnId(9),
      priority: 5,
      createdAt: '2026-10-17T09:00:00.000Z',
    });
    const [first, second, third] = [fakeJob(), fakeJob(), fakeJob()];
    const place = new Map([third, first, second].map((job, index) => [job.id, index]));
    const entries = pendingEntries(
      [first, agent, second, third],
      'all',
      noTurn,
      (id) => place.get(id) ?? 0,
    );
    // the agent request (priority 5) runs after the user's one (10); the user's jobs share a turn: the job placed first is in front
    expect(entries.map((e) => [e.id, e.more])).toEqual([
      [agent.id, 0],
      [third.id, 2],
    ]);
  });

  it('gives a running job its count and, once the studio holds one, the URL of its live preview', () => {
    const counting = fakeJob({
      turnId: turnId(1),
      state: 'running',
      progress: { phase: 'running', step: 12, steps: 25 },
    });
    const previewed = fakeJob({
      turnId: turnId(2),
      state: 'running',
      progress: { phase: 'running', step: 12, steps: 25, preview: 3 },
    });
    const entries = pendingEntries([counting, previewed], 'all', noTurn);
    const plain = entries.find((e) => e.id === counting.id);
    const live = entries.find((e) => e.id === previewed.id);

    expect(plain).toMatchObject({ count: { step: 12, steps: 25 }, previewUrl: null });
    expect(live).toMatchObject({
      count: { step: 12, steps: 25 },
      previewUrl: `/jobs/${previewed.id}/preview?rev=3`,
    });
  });

  it('keeps a job whose model is not held in its group, and says so on its tile', () => {
    const held = fakeJob({
      state: 'waiting_model',
      waitingFor: { kind: 'model', keys: ['llm'], auto: false, loading: false },
    });
    const [entry] = pendingEntries([held], 'all', noTurn);

    expect(entry).toMatchObject({ id: held.id, state: 'waiting_model', loading: false });
    expect(
      jobStateWord(
        { state: 'waiting_model', loading: false },
        { paused: false, engineState: 'ready' },
      ),
    ).toBe(w().web.entities.frame.job.state.modelNotInMemory);
  });

  it('has no count at a loader node, no preview unless the job runs, and never calls a running job «loading»', () => {
    const loading = fakeJob({
      turnId: turnId(1),
      state: 'running',
      progress: { phase: 'loading' },
    });
    const starting = fakeJob({
      turnId: turnId(2),
      state: 'starting',
      progress: { phase: 'running', step: 1, steps: 4, preview: 9 },
    });
    const entries = pendingEntries([loading, starting], 'all', noTurn);
    const first = entries.find((e) => e.id === loading.id);
    const second = entries.find((e) => e.id === starting.id);

    expect(first).toMatchObject({ count: null, previewUrl: null, loading: false });
    expect(second).toMatchObject({ count: { step: 1, steps: 4 }, previewUrl: null });
  });
});

describe('the request’s place', () => {
  const turnId = fakeId('trn', 300) as TurnId;
  const turn = (counts: Partial<QueueTurnProgress> = {}): QueueTurnProgress => ({
    turnId,
    total: 4,
    done: 1,
    failed: 0,
    cancelled: 0,
    ...counts,
  });

  it('counts the frames the request still makes as the queue’s row does, and the frame in front after the ones that ended', () => {
    for (const counts of [{}, { cancelled: 1 }, { done: 2, failed: 1 }, { cancelled: 4 }]) {
      const progress = turn(counts);
      expect(requestPlace(progress, 1).total).toBe(Math.max(framesOf(progress), 1));
    }
    expect(requestPlace(turn(), 3)).toEqual({ nth: 2, total: 4 });
    expect(requestPlace(turn({ done: 1, failed: 1 }), 2)).toEqual({ nth: 3, total: 4 });
    // a frame cancelled before it ran takes no place: three frames are left and the second is in front
    expect(requestPlace(turn({ cancelled: 1 }), 2)).toEqual({ nth: 2, total: 3 });
  });

  it('never puts the frame in front past the end, and counts the live jobs while no spell knows the request', () => {
    expect(requestPlace(turn({ done: 4 }), 1)).toEqual({ nth: 4, total: 4 });
    expect(requestPlace(undefined, 3)).toEqual({ nth: 1, total: 3 });
  });

  it('is on the tile of a request, from the queue’s count of it', () => {
    const running = fakeJob({ turnId, state: 'running' });
    const queued = [1, 2].map(() => fakeJob({ turnId, state: 'queued' }));
    const [alone] = pendingEntries([running, ...queued], 'all', () => undefined);

    expect(alone).toMatchObject({ nth: 1, total: 3, more: 2 });
    expect(alone && placed(alone, turn())).toMatchObject({ nth: 2, total: 4, more: 2 });
    expect(alone && placed(alone, undefined)).toBe(alone);
  });
});
