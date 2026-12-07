import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { flush, id, setup } from '../../testing/scheduler-fixture.ts';

import type { LeaseInfo } from './scheduler-lease.ts';

const lease = (n: number, over: Partial<LeaseInfo> = {}): { lease: LeaseInfo; signal?: never } => ({
  lease: {
    id: `llm_000000000${String(n)}`,
    kind: 'prompt',
    label: 'prompt',
    author: 'user',
    ...over,
  },
});

/**
 * A helper call as the HTTP client makes it: it ends `CANCELLED` when its signal aborts (`late` holds that end back until
 * `settle`, as a request that takes its time to close) and answers when `finish` is called.
 */
const makeCall = (late = false) => {
  const runs: { signal: AbortSignal; finish: (answer: string) => void; settle: () => void }[] = [];
  const task = (signal: AbortSignal): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      const end = (): void => {
        reject(new AppError('CANCELLED', 'The LLM call was cancelled'));
      };
      runs.push({ signal, finish: resolve, settle: end });
      signal.addEventListener('abort', () => {
        if (!late) end();
      });
    });
  return { runs, task };
};

describe('a pause and the helper calls', () => {
  it('stops a running call at once and waits again; resume runs it again before the frames and its caller gets the answer', async () => {
    const t = setup();
    const call = makeCall();
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    expect(t.scheduler.status().llm).toMatchObject([{ state: 'running' }]);

    t.scheduler.pause();
    await flush();
    expect(call.runs[0]?.signal.aborted).toBe(true);
    expect(t.scheduler.status().llm).toMatchObject([{ id: 'llm_0000000001', state: 'waiting' }]);
    expect(t.scheduler.status().llm[0]?.startedAt).toBeUndefined();
    t.add(1);
    await flush();
    expect(t.started).toEqual([]);

    t.scheduler.resume();
    await flush();
    expect(call.runs).toHaveLength(2);
    expect(t.started).toEqual([]); // the call holds the lane: the frame waits for it
    call.runs[1]?.finish('written');
    await expect(answer).resolves.toBe('written');
    await flush();
    expect(t.started).toEqual([id(1)]);
    expect(t.scheduler.status().llm).toEqual([]);
  });

  it('holds a call that waits, and one asked during the pause, until resume; they run in arrival order', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    await flush();
    const first = makeCall();
    const second = makeCall();
    const waiting = t.scheduler.withGpu(first.task, lease(1));
    t.scheduler.pause();
    t.release(id(1));
    await flush();
    const asked = t.scheduler.withGpu(second.task, lease(2, { kind: 'describe' }));
    await flush();

    expect(first.runs).toHaveLength(0);
    expect(second.runs).toHaveLength(0);
    expect(t.scheduler.status().llm.map((task) => task.state)).toEqual(['waiting', 'waiting']);

    t.scheduler.resume();
    await flush();
    expect(first.runs).toHaveLength(1);
    expect(second.runs).toHaveLength(0); // one call at a time
    first.runs[0]?.finish('one');
    await expect(waiting).resolves.toBe('one');
    await flush();
    second.runs[0]?.finish('two');
    await expect(asked).resolves.toBe('two');
    await flush();
    expect(t.started).toEqual([id(1), id(1)]); // the interrupted frame runs again after the calls
  });

  it('does not stay halted when resume lands before the aborted call settles: the call runs again and the frames follow', async () => {
    const t = setup();
    const call = makeCall(true);
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    t.scheduler.pause();
    await flush();
    t.scheduler.resume();
    await flush();
    t.add(1);
    await flush();
    expect(call.runs).toHaveLength(1); // its abort has not settled yet

    call.runs[0]?.settle();
    await flush();
    expect(call.runs).toHaveLength(2);
    call.runs[1]?.finish('late');
    await expect(answer).resolves.toBe('late');
    await flush();
    expect(t.started).toEqual([id(1)]);
    expect(t.scheduler.status().llm).toEqual([]);
  });

  it('parks the call a second pause meets in quick succession', async () => {
    const t = setup();
    const call = makeCall(true);
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    t.scheduler.pause();
    t.scheduler.resume();
    t.scheduler.pause();
    call.runs[0]?.settle();
    await flush();
    expect(call.runs).toHaveLength(1);
    expect(t.scheduler.status().llm).toMatchObject([{ state: 'waiting' }]);

    t.scheduler.resume();
    await flush();
    call.runs[1]?.finish('ok');
    await expect(answer).resolves.toBe('ok');
  });

  it('drops a parked call a cancel takes off, and the queue goes on', async () => {
    const t = setup();
    const call = makeCall();
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    t.scheduler.pause();
    await flush();
    t.add(1);

    expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
    await expect(answer).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(t.scheduler.status().llm).toEqual([]);
    t.scheduler.resume();
    await flush();
    expect(call.runs).toHaveLength(1);
    expect(t.started).toEqual([id(1)]);
  });

  it('ends a call the user cancelled while its pause abort was still settling, never parks it', async () => {
    const t = setup();
    const call = makeCall(true);
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    t.scheduler.pause();
    await flush();
    expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
    call.runs[0]?.settle();

    await expect(answer).rejects.toMatchObject({ code: 'CANCELLED' });
    await flush();
    expect(t.scheduler.status().llm).toEqual([]);
  });

  it("drops a parked call when its caller's signal aborts", async () => {
    const t = setup();
    const call = makeCall();
    const caller = new AbortController();
    const answer = t.scheduler.withGpu(call.task, { ...lease(1), signal: caller.signal });
    await flush();
    t.scheduler.pause();
    await flush();
    caller.abort();

    await expect(answer).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(t.scheduler.status().llm).toEqual([]);
  });

  it('answers a parked call CANCELLED when the studio stops', async () => {
    const t = setup();
    const call = makeCall();
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    t.scheduler.pause();
    await flush();
    const stopped = t.scheduler.stop();
    await expect(answer).rejects.toMatchObject({ code: 'CANCELLED' });
    await stopped;
  });

  it("aborts the helper's start a pause finds running, keeps it waiting, and runs it again on resume before the call behind it", async () => {
    const t = setup();
    const start = makeCall();
    const started = t.scheduler.withGpu(start.task, lease(1, { kind: 'load', label: 'Qwen' }));
    await flush();
    const behind = makeCall();
    const answer = t.scheduler.withGpu(behind.task, lease(2));
    await flush();
    t.scheduler.pause();
    await flush();
    expect(start.runs[0]?.signal.aborted).toBe(true);
    expect(t.scheduler.status().llm).toMatchObject([
      { id: 'llm_0000000001', kind: 'load', state: 'waiting' },
      { id: 'llm_0000000002', state: 'waiting' },
    ]);
    expect(behind.runs).toHaveLength(0);

    t.scheduler.resume();
    await flush();
    expect(start.runs).toHaveLength(2);
    expect(behind.runs).toHaveLength(0); // the start first
    start.runs[1]?.finish('up');
    await expect(started).resolves.toBe('up');
    await flush();
    behind.runs[0]?.finish('written');
    await expect(answer).resolves.toBe('written');
  });

  it('keeps a start that waits behind a call, and runs it before the call queued after it when the pause is over', async () => {
    const t = setup();
    const first = makeCall();
    const firstAnswer = t.scheduler.withGpu(first.task, lease(1));
    await flush();
    const start = makeCall();
    const started = t.scheduler.withGpu(start.task, lease(2, { kind: 'load', label: 'Qwen' }));
    const last = makeCall();
    const lastAnswer = t.scheduler.withGpu(last.task, lease(3));
    await flush();
    t.scheduler.pause();
    await flush();
    expect(t.scheduler.status().llm.map((task) => task.state)).toEqual([
      'waiting',
      'waiting',
      'waiting',
    ]);

    t.scheduler.resume();
    await flush();
    first.runs[1]?.finish('one');
    await expect(firstAnswer).resolves.toBe('one');
    await flush();
    expect(start.runs).toHaveLength(1);
    expect(last.runs).toHaveLength(0);
    start.runs[0]?.finish('up');
    await expect(started).resolves.toBe('up');
    await flush();
    last.runs[0]?.finish('three');
    await expect(lastAnswer).resolves.toBe('three');
  });

  it('runs a start asked during the pause at once', async () => {
    const t = setup();
    t.scheduler.pause();
    const asked = makeCall();
    const answer = t.scheduler.withGpu(asked.task, lease(2, { kind: 'load', label: 'Qwen' }));
    await flush();
    expect(asked.runs).toHaveLength(1);
    asked.runs[0]?.finish('up');
    await expect(answer).resolves.toBe('up');
  });

  it('answers CANCELLED to a held start that was cancelled during the pause and never runs it on resume', async () => {
    const t = setup();
    const start = makeCall();
    const started = t.scheduler.withGpu(start.task, lease(1, { kind: 'load', label: 'Qwen' }));
    await flush();
    t.scheduler.pause();
    await flush();
    expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
    await expect(started).rejects.toMatchObject({ code: 'CANCELLED' });

    t.scheduler.resume();
    await flush();
    expect(start.runs).toHaveLength(1);
    expect(t.scheduler.status().llm).toEqual([]);
  });

  it('answers the call that was running before the one behind it when the resume comes before its abort settles', async () => {
    const t = setup();
    const a = makeCall(true);
    const answerA = t.scheduler.withGpu(a.task, lease(1));
    await flush();
    const b = makeCall();
    const answerB = t.scheduler.withGpu(b.task, lease(2));
    await flush();
    t.scheduler.pause();
    await flush();
    t.scheduler.resume();
    await flush();
    a.runs[0]?.settle();
    await flush();
    expect(a.runs).toHaveLength(2);
    expect(b.runs).toHaveLength(0);
    a.runs[1]?.finish('a');
    await expect(answerA).resolves.toBe('a');
    await flush();
    b.runs[0]?.finish('b');
    await expect(answerB).resolves.toBe('b');
  });

  it("keeps llama.cpp's own turn (new flags, a build switched in) that waits behind a call: it runs, and the call waits for resume", async () => {
    const t = setup();
    const call = makeCall();
    const answer = t.scheduler.withGpu(call.task, lease(1));
    await flush();
    const own = makeCall();
    const applied = t.scheduler.withGpu(own.task, {
      ...lease(2, { kind: 'load', label: 'llama.cpp' }),
      outlivesPause: true,
    });
    await flush();

    t.scheduler.pause();
    await flush();
    expect(own.runs).toHaveLength(1);
    expect(own.runs[0]?.signal.aborted).toBe(false);
    own.runs[0]?.finish('parked');
    await expect(applied).resolves.toBe('parked');
    expect(call.runs).toHaveLength(1);

    t.scheduler.resume();
    await flush();
    call.runs[1]?.finish('written');
    await expect(answer).resolves.toBe('written');
  });
});

describe('a start asked before the pause, its lease made after it', () => {
  const start = (askedAt: number) => ({
    ...lease(1, { kind: 'load', label: 'Qwen' }),
    askedAt,
  });

  it.each([
    ['before', -5],
    ['in the same millisecond as', 0],
  ])(
    'holds a start asked %s the pause until resume, then runs it before the call behind it',
    async (_when, offset) => {
      const t = setup();
      const pausedAt = t.clock.now().getTime();
      t.scheduler.pause();
      const first = makeCall();
      const started = t.scheduler.withGpu(first.task, start(pausedAt + offset));
      const second = makeCall();
      const answer = t.scheduler.withGpu(second.task, lease(2));
      await flush();
      expect(first.runs).toHaveLength(0);
      expect(second.runs).toHaveLength(0);

      t.scheduler.resume();
      await flush();
      expect(first.runs).toHaveLength(1);
      expect(second.runs).toHaveLength(0); // the start first
      first.runs[0]?.finish('up');
      await expect(started).resolves.toBe('up');
      await flush();
      second.runs[0]?.finish('written');
      await expect(answer).resolves.toBe('written');
    },
  );

  it('runs a start asked after the pause began at once', async () => {
    const t = setup();
    const pausedAt = t.clock.now().getTime();
    t.scheduler.pause();
    const asked = makeCall();
    const answer = t.scheduler.withGpu(asked.task, start(pausedAt + 1));
    await flush();
    expect(asked.runs).toHaveLength(1);
    asked.runs[0]?.finish('up');
    await expect(answer).resolves.toBe('up');
  });

  it('holds a start whose look a second pause overtook, after a pause and a resume it was asked before', async () => {
    const t = setup();
    const askedAt = t.clock.now().getTime();
    t.scheduler.pause();
    t.scheduler.resume();
    t.clock.set(new Date(askedAt + 10).toISOString());
    t.scheduler.pause();
    const call = makeCall();
    const started = t.scheduler.withGpu(call.task, start(askedAt));
    await flush();
    expect(call.runs).toHaveLength(0);

    t.scheduler.resume();
    await flush();
    call.runs[0]?.finish('up');
    await expect(started).resolves.toBe('up');
  });
});
