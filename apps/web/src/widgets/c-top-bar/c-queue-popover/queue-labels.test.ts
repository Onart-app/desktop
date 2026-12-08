import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { fakeId, fakeJob } from '../../../testing/fake-gallery.ts';
import {
  describeRow,
  describeSideRow,
  llmSeconds,
  SPELL_SEGMENTS_MAX,
  spellSummary,
} from './queue-labels.ts';
import { buildQueueRows } from './queue-model.ts';

import type { RowContext } from './queue-labels.ts';
import type { JobRow, QueueRow } from './queue-model.ts';
import { MAX_SEEDS_PER_REQUEST } from '@onart/contracts';

import type { Job, LlmTask, QueueTurnProgress } from '@onart/contracts';

const idle = { paused: false, engineState: 'ready' } as const;
const progress = (step: number, steps: number) => ({ phase: 'running', step, steps }) as const;

describe('describeRow', () => {
  const open = fakeId('prj', 1);
  const other = fakeId('prj', 2);
  const context: RowContext = {
    ...idle,
    openProjectId: open as RowContext['openProjectId'],
    projectName: (id) => (id === other ? 'Poster' : undefined),
    modelName: (id) => (id === 'stub' ? 'Stub model' : id),
    nowMs: Date.parse('2026-10-18T10:00:30.000Z'),
    frozen: false,
  };
  const row = (job: ReturnType<typeof fakeJob>, prompt: string | null, count = 1): QueueRow => ({
    kind: 'job',
    key: job.id,
    scope: 'now',
    job,
    turnId: job.turnId,
    jobIds: [job.id],
    count,
    prompt,
  });

  it('names the project first when it is not the open one, then the live jobs of the turn', () => {
    const view = describeRow(
      row(fakeJob({ state: 'queued', projectId: other }), 'a fox', 3),
      context,
    );
    expect(view.meta).toEqual(['Poster', '×3']);
    // an unknown project name leaves just the number
    const unknown = describeRow(
      row(fakeJob({ state: 'queued', projectId: fakeId('prj', 5) }), 'a fox', 2),
      context,
    );
    expect(unknown.meta).toEqual(['×2']);
    // no open project (the liked view): every row names its project
    const liked = describeRow(row(fakeJob({ state: 'queued', projectId: other }), 'x'), {
      ...context,
      openProjectId: null,
    });
    expect(liked.meta).toEqual(['Poster']);
  });

  it('falls back to the model when the turn is not known, and reads a procedure by its name', () => {
    expect(describeRow(row(fakeJob({ state: 'queued' }), null), context).text).toBe('Stub model');
    expect(describeRow(row(fakeJob({ state: 'queued' }), ''), context).text).toBe('Stub model');
    const upscale = fakeJob({ state: 'queued', mode: 'upscale-2048' });
    expect(describeRow(row(upscale, null), context).text).toBe(
      w().web.entities.frame.job.procedure.upscale2048,
    );
  });

  it('hangs the source frame of any job that works on a frame as its thumbnail, and no other row', () => {
    const cutout = fakeJob({ state: 'queued', mode: 'cutout', sourceFrameId: 'frm_0123456789' });
    expect(describeRow(row(cutout, null), context).thumb).toBe('frm_0123456789');
    // an edit of a frame is a generation mode: it hangs its source too, and keeps its prompt as its words
    const edit = fakeJob({ state: 'queued', mode: 'inpaint', sourceFrameId: 'frm_0123456789' });
    expect(describeRow(row(edit, 'a fox'), context)).toMatchObject({
      thumb: 'frm_0123456789',
      text: 'a fox',
    });
    // a job made from a prompt alone has none, a post-process job from before the field has none
    expect(describeRow(row(fakeJob({ state: 'queued' }), 'a'), context).thumb).toBeNull();
    expect(
      describeRow(row(fakeJob({ state: 'queued', mode: 'cutout' }), null), context).thumb,
    ).toBeNull();
  });

  it('marks a request that draws with the diffusion icon, and one that works on a frame with that frame instead', () => {
    expect(describeRow(row(fakeJob({ state: 'queued' }), 'a'), context).whatIcon).toBe(
      'model-diffusion',
    );
    const edit = fakeJob({ state: 'queued', mode: 'inpaint', sourceFrameId: 'frm_0123456789' });
    expect(describeRow(row(edit, 'a'), context).whatIcon).toBeNull();
  });

  it('gives the running row its bar, and every job row the request’s cancel', () => {
    const running = fakeJob({ state: 'running', progress: progress(10, 40) });
    const now = describeRow(row(running, 'a'), context);
    expect(now).toMatchObject({
      bar: { fraction: 0.25 },
      state: `${w().web.entities.frame.job.state.generating} 10 / 40`,
      cancelLabel: w().web.widgets.cTopBar.queue.cancelRequest,
      cancellable: true,
    });

    const { next } = buildQueueRows([fakeJob({ turnId: running.turnId, state: 'queued' })]);
    expect(next).toHaveLength(1);
    const [waiting] = next.map((item) => describeRow(item, context));
    expect(waiting).toMatchObject({
      bar: null,
      cancelLabel: w().web.widgets.cTopBar.queue.cancelRequest,
    });
  });

  it('offers the skip on the running row only while its frame can be ended early', () => {
    const at = (step: number, skippable: boolean) =>
      describeRow(
        row(fakeJob({ state: 'running', progress: { ...progress(step, 25), skippable } }), 'a'),
        context,
      );
    expect(at(3, true).skip).toBe(true);
    expect(at(0, true).skip).toBeUndefined();
    expect(at(24, true).skip).toBeUndefined();
    expect(at(3, false).skip).toBeUndefined();
  });
});

describe('a waiting job’s row', () => {
  const context: RowContext = {
    ...idle,
    openProjectId: null,
    projectName: () => undefined,
    modelName: (id) => id,
    nowMs: 0,
    frozen: false,
  };
  const waiting = (job: ReturnType<typeof fakeJob>, over: Partial<JobRow> = {}): JobRow => ({
    kind: 'job',
    key: job.turnId,
    scope: 'next',
    job,
    turnId: job.turnId,
    jobIds: [job.id],
    count: 1,
    prompt: 'a fox',
    ...over,
  });

  it('writes the turn’s errors and what it waits for inside a spell; the count is the stepper’s', () => {
    const job = fakeJob({ state: 'waiting_gpu' });
    const turn = { turnId: job.turnId, total: 8, done: 3, failed: 1, cancelled: 0 };
    const view = describeRow(waiting(job), { ...context, turn: () => turn });
    expect(view.meta).toEqual([
      w().web.widgets.cTopBar.queue.errors(1),
      w().web.entities.frame.job.state.waitingGpu,
    ]);
    expect(view.count).toMatchObject({ made: 3, total: 8 });
    expect(view.state).toBe('');
  });

  it('says nothing of a job that only waits its turn: its stepper stands alone in the row’s count', () => {
    const job = fakeJob({ state: 'queued' });
    const turn = { turnId: job.turnId, total: 8, done: 3, failed: 0, cancelled: 0 };
    expect(describeRow(waiting(job), { ...context, turn: () => turn }).meta).toEqual([]);
  });
});

describe('the frames stepper of a generate request’s row', () => {
  const context: RowContext = {
    ...idle,
    openProjectId: null,
    projectName: () => undefined,
    modelName: (id) => id,
    nowMs: 0,
    frozen: false,
  };
  const turnId = fakeId('trn', 7);
  const progressOf = (over: Partial<QueueTurnProgress> = {}): QueueTurnProgress => ({
    turnId: turnId as QueueTurnProgress['turnId'],
    total: 4,
    done: 1,
    failed: 0,
    cancelled: 0,
    ...over,
  });
  const jobs = (...states: Job['state'][]) => states.map((state) => fakeJob({ turnId, state }));
  const rowsOf = (list: Job[], turn: QueueTurnProgress | undefined) => {
    const rows = buildQueueRows(list);
    const known = { ...context, turn: () => turn };
    return {
      now: rows.now === null ? null : describeRow(rows.now, known),
      next: rows.next.map((row) => describeRow(row, known)),
    };
  };

  it('stands on the «Зараз» row of a request of 8 running its 4th as 3 / 8, − stopping at the running frame', () => {
    const { now, next } = rowsOf(
      jobs('running', 'queued', 'queued', 'queued', 'queued'),
      progressOf({ total: 8, done: 3 }),
    );
    expect(now?.count).toEqual({ made: 3, total: 8, min: 4, max: MAX_SEEDS_PER_REQUEST });
    // the stepper says the count: the row keeps no «done / frames»
    expect(now?.meta).toEqual([]);
    expect(next).toEqual([]);
  });

  it('never lets − go below the frames made, nor cancel a running frame', () => {
    // three made, one running, none waiting: − is out of room
    const solo = rowsOf(jobs('running'), progressOf({ total: 4, done: 3 }));
    expect(solo.now?.count).toEqual({ made: 3, total: 4, min: 4, max: MAX_SEEDS_PER_REQUEST });
    // failed frames are not made: the waiting ones still bound the least total, and the made ones bound it from below
    const many = rowsOf(jobs('running', 'queued'), progressOf({ total: 8, done: 7 }));
    expect(many.now?.count?.min).toBe(7);
  });

  it('counts a waiting request’s frames not cancelled and keeps the errors and the wait word in the meta', () => {
    const { next } = rowsOf(
      jobs('waiting_gpu'),
      progressOf({ total: 6, done: 2, failed: 1, cancelled: 2 }),
    );
    expect(next[0]?.count).toMatchObject({ made: 2, total: 4, min: 3 });
    expect(next[0]?.meta).toEqual([
      w().web.widgets.cTopBar.queue.errors(1),
      w().web.entities.frame.job.state.waitingGpu,
    ]);
  });

  it('is absent while the spell does not know the turn, which keeps today’s «×N»', () => {
    const { now } = rowsOf(jobs('running', 'queued', 'queued'), undefined);
    expect(now?.count).toBeUndefined();
    expect(now?.meta).toEqual(['×3']);
  });

  it('is absent on a post-processing run, an LLM call, a download’s kin and the other side’s work', () => {
    const upscale = fakeJob({ turnId, state: 'queued', mode: 'upscale-2048' });
    expect(rowsOf([upscale], progressOf()).now).toBeNull();
    expect(rowsOf([upscale], progressOf()).next[0]?.count).toBeUndefined();
    const llm = describeRow(
      {
        kind: 'llm',
        key: 'llm_0000000001',
        scope: 'next',
        task: {
          id: 'llm_0000000001',
          kind: 'prompt',
          state: 'waiting',
          label: 'warmer',
          author: 'user',
          createdAt: '2026-10-18T09:59:59.000Z',
        },
      },
      context,
    );
    expect(llm.count).toBeUndefined();
    const side = describeSideRow(
      { running: false, progress: null, waiting: 1, helper: 0, items: 2, spell: null },
      'session',
    );
    expect(side.count).toBeUndefined();
  });
});

describe('the spell’s line', () => {
  const spell = {
    startedAt: '2026-10-18T10:00:00.000Z',
    total: 24,
    done: 7,
    failed: 2,
    cancelled: 0,
  };
  const twoMinutesIn = Date.parse('2026-10-18T10:02:00.000Z');

  const turnA = fakeId('trn', 1) as QueueTurnProgress['turnId'];
  const turnB = fakeId('trn', 2) as QueueTurnProgress['turnId'];
  const turnOf = (turnId: QueueTurnProgress['turnId'], over: Partial<QueueTurnProgress> = {}) => ({
    turnId,
    total: 12,
    done: 0,
    failed: 0,
    cancelled: 0,
    ...over,
  });
  const two = [turnOf(turnA, { done: 7, failed: 2 }), turnOf(turnB)];
  const idleRun = { fraction: 0, turnId: null };

  it('counts without a word for the frames, adds the errors, and the estimate only once two frames are done', () => {
    const words = w().web.widgets.cTopBar.queue;
    expect(
      spellSummary({ ...spell, done: 1, failed: 0 }, twoMinutesIn, idleRun, two).parts,
    ).toEqual([words.total({ done: 1, frames: 24 })]);
    expect(spellSummary(spell, twoMinutesIn, idleRun, two)).toMatchObject({
      parts: [words.total({ done: 7, frames: 24 }), words.errors(2)],
      bar: 9 / 24,
      eta: '≈ 4m',
    });
    expect(
      spellSummary({ ...spell, done: 1, failed: 0 }, twoMinutesIn, idleRun, two).eta,
    ).toBeNull();
  });

  it('has no line while one request stands in the spell (its row says its frames), and keeps the estimate', () => {
    expect(spellSummary(spell, twoMinutesIn, idleRun, [turnOf(turnA)])).toEqual({
      parts: [],
      bar: 9 / 24,
      segments: [],
      eta: '≈ 4m',
    });
  });

  it('cuts the line into a segment per frame, the running one at its step', () => {
    const { segments } = spellSummary(
      { ...spell, total: 6, done: 2, failed: 1 },
      twoMinutesIn,
      { fraction: 0.5, turnId: turnA },
      two,
    );
    expect(segments).toEqual([1, 1, 1, 0.5, 0, 0]);
  });

  it('cuts it into a segment per request once the frames would be narrower than the studio draws', () => {
    const frames = SPELL_SEGMENTS_MAX + 1;
    const { segments } = spellSummary(
      { ...spell, total: frames, done: 6, failed: 0 },
      twoMinutesIn,
      { fraction: 0.5, turnId: turnB },
      [turnOf(turnA, { total: 20, done: 6 }), turnOf(turnB, { total: 21, cancelled: 1 })],
    );
    expect(segments).toEqual([0.3, 0.025]);
  });
});

describe('llmSeconds', () => {
  const startedAt = '2026-10-18T10:00:00.000Z';

  it('counts whole seconds since the start, never below zero', () => {
    expect(llmSeconds({ startedAt }, Date.parse('2026-10-18T10:00:12.900Z'))).toBe('12s');
    expect(llmSeconds({ startedAt }, Date.parse(startedAt))).toBe('0s');
    // the phone's clock may run behind the PC's
    expect(llmSeconds({ startedAt }, Date.parse('2026-10-18T09:59:58.000Z'))).toBe('0s');
  });
});

describe('describeRow for a call to the local LLM', () => {
  const context: RowContext = {
    paused: false,
    engineState: 'ready',
    openProjectId: null,
    projectName: () => undefined,
    modelName: (id) => id,
    nowMs: Date.parse('2026-10-18T10:00:12.400Z'),
    frozen: false,
  };
  const task = (state: LlmTask['state'], over: Partial<LlmTask> = {}): LlmTask => ({
    id: 'llm_0000000001',
    kind: 'prompt',
    state,
    label: 'prompt',
    author: 'user',
    createdAt: '2026-10-18T09:59:59.000Z',
    ...(state === 'waiting' ? {} : { startedAt: '2026-10-18T10:00:00.000Z' }),
    ...over,
  });
  const view = (item: LlmTask, scope: 'now' | 'next', over: Partial<RowContext> = {}) =>
    describeRow({ kind: 'llm', key: item.id, scope, task: item }, { ...context, ...over });

  it('waits with no seconds and no bar, and cools down with no ×', () => {
    // a «Далі» row is one line: its section head says the state
    expect(view(task('waiting'), 'next')).toMatchObject({
      state: '',
      meta: [],
      bar: null,
      cancellable: true,
    });
    expect(view(task('releasing'), 'now')).toMatchObject({
      state: w().web.widgets.cTopBar.llm.releasing,
      meta: [],
      bar: null,
      cancellable: false,
    });
  });

  it('words a call by its kind, never by the code word it is labelled with; a load names its model', () => {
    expect(view(task('waiting'), 'next').text).toBe(w().web.widgets.cTopBar.queue.promptCall);
    expect(view(task('running', { kind: 'load', label: 'Qwen3.5 4B' }), 'now').text).toBe(
      'Qwen3.5 4B',
    );
  });

  it('hides the seconds while the stream is lost, but keeps the call and its bar', () => {
    expect(view(task('running'), 'now', { frozen: true })).toMatchObject({
      meta: [],
      bar: 'indeterminate',
    });
  });
});

describe('the other side as one opaque row', () => {
  const work = { running: true, progress: 0.4, waiting: 2, helper: 0, items: 3, spell: null };

  it('names its side, counts its items and carries the running job’s progress, with nothing to press or cancel', () => {
    const view = describeSideRow(work, 'session');
    expect(view).toMatchObject({
      kind: 'side',
      text: w().common.sideNames.session,
      meta: ['×3'],
      bar: { fraction: 0.4 },
      cancellable: false,
      jobIds: [],
      thumb: null,
    });
    expect(describeSideRow({ ...work, running: false, progress: null }, 'normal')).toMatchObject({
      text: w().common.sideNames.normal,
      scope: 'next',
      bar: null,
    });
  });

  it('draws the count the studio gives: every item the other side holds, nothing for one or none', () => {
    expect(describeSideRow({ ...work, items: 2 }, 'session').meta).toEqual(['×2']);
    expect(describeSideRow({ ...work, items: 1 }, 'session').meta).toEqual([]);
    expect(describeSideRow({ ...work, running: false, items: 0 }, 'session').meta).toEqual([]);
  });
});
