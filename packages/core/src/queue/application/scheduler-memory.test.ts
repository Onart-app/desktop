import { describe, expect, it } from 'vitest';

import { failure, flush, id, partOf, setup } from '../../testing/scheduler-fixture.ts';

import type { MemoryCause, MemoryPartKey } from '@onart/contracts';

/** A cause of a manual act, as the user's click names it. */
const lead: MemoryCause = { kind: 'user', at: '2026-10-16T12:00:00.000Z' };

type World = ReturnType<typeof setup>;

/** A load of the user's as the memory service makes it at the GPU's turn: the turn lasts until the parts are in memory. */
const loadAct = (t: World, keys: MemoryPartKey[]): Promise<void> =>
  t.scheduler.act(async (signal) => {
    await t.memory.load(keys, 'vram', lead, signal);
    return { answer: undefined, settled: Promise.resolve() };
  });

/** An unload of the user's at the GPU's turn: the parts leave memory before the next job starts. */
const unloadAct = (t: World, keys: MemoryPartKey[]): Promise<void> =>
  t.scheduler.act(async () => {
    await t.memory.unload(keys, 'none', lead);
    return { answer: undefined, settled: Promise.resolve() };
  });

describe('an engine dropped under a running job', () => {
  const dropped = { code: 'ENGINE_UNAVAILABLE', message: 'the engine is not reachable' } as const;

  it('parks the job, says the engine crashed, and nothing comes back by itself', async () => {
    const t = setup({
      act: (_job, attempt) => (attempt === 1 ? dropped : 'done'),
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
    });
    t.add(1);
    await flush();
    t.memory.changed();
    await flush();

    expect(t.state(1)).toBe('waiting_model');
    expect(t.started).toEqual([id(1)]);
    expect(t.memory.asked.map((act) => [act.act, act.cause])).toEqual([
      ['engine-exit', expect.objectContaining({ by: 'crash' })],
    ]);
  });

  it('fails a job that names no part: no load is what it could wait for, and no change of memory runs it again', async () => {
    const t = setup({ act: (_job, attempt) => (attempt === 1 ? dropped : 'done') });
    t.add(1);
    await flush();
    t.memory.changed();
    await flush();

    expect(t.state(1)).toBe('failed');
    expect(t.started).toEqual([id(1)]);
  });
});

describe('an out-of-memory failure under a running job', () => {
  it('parks the auto helper and runs the job again even when the offload is refused', async () => {
    const t = setup({
      act: (_job, attempt) => (attempt === 1 ? failure('oom') : 'done'),
      parts: (model) => [partOf(model)],
      llmMb: 9000,
      llmParkable: true,
      offloadRefused: true,
    });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.memory.asked.map((act) => act.act)).toEqual(['offload', 'park']);
  });
});

describe('a procedure part with a diffusion loader', () => {
  const parts = (model: string) => [{ ...partOf(model), loadType: 'aux' as const }];

  it('loads by itself while the helper switch is on, whatever the diffusion switch says', async () => {
    const t = setup({ absent: [partOf('b').key], parts, auto: { aux: true } });
    t.add(1, { model: 'b' });
    await flush();

    expect(t.memory.asked.map((act) => act.act)).toEqual(['load']);
    expect(t.started).toEqual([id(1)]);
  });

  it('waits, with no load on its way, while only the diffusion switch is on', async () => {
    const t = setup({ absent: [partOf('b').key], parts, auto: { diffusion: true } });
    t.add(1, { model: 'b' });
    await flush();

    expect(t.memory.asked).toEqual([]);
    expect(t.state(1)).toBe('waiting_model');
    expect(t.jobs.findById(id(1))?.waitingFor).toMatchObject({ kind: 'model', auto: false });
  });
});

describe('memory under the queue', () => {
  it('a waiting job runs after its Load, a job of a held model passes it, a job that arrives while another runs waits at once, and the arrival order is kept', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      act: (job) => (job === id(2) ? 'hold' : 'done'),
    });
    t.add(1, { model: 'b' });
    t.add(2, { model: 'a' });
    await flush();
    // job 3 arrives while job 2 runs: its part is not held, so it reads «waiting_model» now (not «queued» behind the run)
    t.add(3, { model: 'b' });
    expect([t.state(1), t.state(2), t.state(3)]).toEqual([
      'waiting_model',
      'running',
      'waiting_model',
    ]);
    expect(t.scheduler.status()).toMatchObject({ running: id(2), queued: 0, waitingModel: 2 });
    t.release(id(2));
    await flush();
    expect([t.state(1), t.state(2), t.state(3)]).toEqual([
      'waiting_model',
      'done',
      'waiting_model',
    ]);

    await loadAct(t, [partOf('b').key]);
    await flush();

    expect(t.started).toEqual([id(2), id(1), id(3)]);
    expect([t.state(1), t.state(3)]).toEqual(['done', 'done']);
  });

  it('an «Автоматично» type loads the parts of its job as one Load before it; a refused load leaves it waiting until memory changes, and a cancelled job is not loaded for', async () => {
    const parts = (model: string) => [partOf(model)];
    const loaded = setup({ absent: [partOf('b').key], parts, auto: { diffusion: true } });
    loaded.add(1, { model: 'b' });
    await flush();
    const [first] = loaded.memory.asked;
    expect(loaded.memory.asked).toHaveLength(1);
    expect(first).toMatchObject({ act: 'load' });
    expect(first?.to).toBeUndefined(); // no place asked: each part loads where it is chosen to
    expect(first?.cause).toMatchObject({ kind: 'auto', by: 'user' });
    expect(loaded.started).toEqual([id(1)]);

    const refused = setup({
      absent: [partOf('b').key],
      parts,
      auto: { diffusion: true },
      refuse: { ram: true },
    });
    refused.add(1, { model: 'b' });
    await flush();
    expect(refused.memory.asked).toHaveLength(1);
    expect(refused.state(1)).toBe('waiting_model');
    expect(refused.jobs.findById(id(1))?.waitingFor).toMatchObject({
      kind: 'model',
      auto: false, // no load comes until memory changes
      loading: false,
    });
    expect(refused.started).toEqual([]);

    refused.memory.changed(); // the room said no: a change of memory is the next chance
    await flush();
    expect(refused.memory.asked).toHaveLength(2);
    expect(refused.state(1)).toBe('waiting_model');

    // a job cancelled while its automatic load waits behind another load: that load is never asked
    const cancelled = setup({
      absent: [partOf('b').key, partOf('x').key],
      parts,
      auto: { diffusion: true },
      act: (job) => (job === id(1) ? 'hold' : 'done'),
    });
    cancelled.add(1, { model: 'a' });
    await flush();
    cancelled.memory.holdNext();
    const otherLoad = loadAct(cancelled, [partOf('x').key]);
    cancelled.add(2, { model: 'b' });
    cancelled.release(id(1));
    await flush();
    expect(cancelled.state(2)).toBe('waiting_model');
    expect(cancelled.scheduler.cancel(id(2))).toBe(true);
    cancelled.memory.finish();
    await otherLoad;
    await flush();
    expect(cancelled.memory.asked.map((act) => act.keys)).toEqual([[partOf('x').key]]);
    expect(cancelled.state(2)).toBe('cancelled');
  });

  it('an «Автоматично» load that fails is not tried again, though the failure changed memory (no load spins)', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
      fail: true,
    });
    t.add(1, { model: 'b' });
    await flush();
    t.memory.changed();
    await flush();

    expect(t.memory.asked).toHaveLength(1);
    expect(t.state(1)).toBe('waiting_model');
    expect(t.started).toEqual([]);
  });

  it('a part whose fixed place does not fit fails its job with the room’s error (an explicit error, never a wait), and the next job runs', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
      refuse: { fixed: true },
    });
    t.add(1, { model: 'b' });
    t.add(2, { model: 'a' });
    await flush();

    expect(t.state(1)).toBe('failed');
    expect(t.jobs.findById(id(1))?.error).toMatchObject({
      code: 'GPU_BUSY',
      details: { reason: 'no-room', room: { note: 'no-vram', fixed: true } },
    });
    expect(t.memory.asked).toHaveLength(1); // not asked again on the next change of memory
    expect(t.state(2)).toBe('done');
  });

  it.each([true, false])(
    'a job naming a part the memory does not know fails at once with the part in words, and the next job runs («Автоматично» %s)',
    async (auto) => {
      const strange = partOf('x');
      const t = setup({
        absent: [strange.key],
        parts: (model) => [model === 'x' ? strange : partOf(model)],
        auto: { diffusion: auto },
        unknown: [strange.key],
      });
      t.add(1, { model: 'x' });
      t.add(2, { model: 'a' });
      await flush();

      expect(t.state(1)).toBe('failed');
      expect(t.jobs.findById(id(1))?.error).toMatchObject({
        code: 'NOT_FOUND',
        details: { reason: 'unknown-part', key: strange.key },
      });
      expect(t.jobs.findById(id(1))?.error?.message).toContain(strange.key);
      expect(t.started).toEqual([id(2)]);
      expect(t.state(2)).toBe('done');
    },
  );

  it('a memory act asked while a job runs waits for it, at any number of presses, keeps the lane until its parts settle, and a signal takes it off while it waits', async () => {
    const t = setup({ act: (job) => (job === id(1) ? 'hold' : 'done') });
    t.add(1);
    await flush();
    expect(t.state(1)).toBe('running');

    const order: string[] = [];
    let settle: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const act = (name: string, wait: Promise<void>, signal?: AbortSignal) =>
      t.scheduler.act(
        () => {
          order.push(name);
          return Promise.resolve({ answer: name, settled: wait });
        },
        signal === undefined ? {} : { signal },
      );
    const first = act('first', settled);
    const second = act('second', Promise.resolve());
    const control = new AbortController();
    const dropped = act('dropped', Promise.resolve(), control.signal);
    control.abort();
    await expect(dropped).rejects.toMatchObject({ code: 'CANCELLED' });
    await flush();
    expect(order).toEqual([]); // the job still runs: no act reached the engine

    t.add(2);
    t.release(id(1));
    await flush();
    // the first act answered, but its parts have not settled: the next act and the queued job wait behind it
    await expect(first).resolves.toBe('first');
    expect(order).toEqual(['first']);
    expect(t.started).toEqual([id(1)]);

    settle();
    await flush();
    await expect(second).resolves.toBe('second');
    expect(order).toEqual(['first', 'second']);
    expect(t.started).toEqual([id(1), id(2)]);
  });

  it('a Load goes after the running job and before the queued ones, and a stop ends the load in flight', async () => {
    const seen = new Map<string, number>();
    const t = setup({
      absent: [partOf('b').key, partOf('c').key],
      parts: (model) => (model === 'b' ? [partOf('b')] : []),
      act: (job) => {
        seen.set(job, t.memory.asked.length);
        return job === id(1) ? 'hold' : 'done';
      },
    });
    t.add(1);
    t.add(2);
    await flush();
    const loading = loadAct(t, [partOf('b').key]);
    t.release(id(1));
    await loading;
    await flush();

    expect(t.started).toEqual([id(1), id(2)]);
    expect(seen.get(id(1))).toBe(0);
    expect(seen.get(id(2))).toBe(1);

    const cold = partOf('c').key;
    t.memory.holdNext();
    const inFlight = loadAct(t, [cold]);
    await flush();
    expect(t.memory.loading().has(cold)).toBe(true);
    await t.scheduler.stop();
    await expect(inFlight).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(t.memory.absent.has(cold)).toBe(true);
  });

  it('a part leaving memory sends the queued jobs that need it to waiting_model, in order, and back once it is held', async () => {
    const t = setup({
      act: (job) => (job === id(1) ? 'hold' : 'done'),
      parts: (model) => (model === 'b' ? [partOf('b')] : []),
    });
    t.add(1, { model: 'a' });
    t.add(2, { model: 'b' });
    t.add(3, { model: 'b' });
    await flush();
    const unloading = unloadAct(t, [partOf('b').key]);
    t.release(id(1));
    await unloading;
    await flush();

    expect([t.state(2), t.state(3)]).toEqual(['waiting_model', 'waiting_model']);
    expect(t.jobs.findById(id(2))?.waitingFor).toMatchObject({
      kind: 'model',
      keys: [partOf('b').key],
    });

    await loadAct(t, [partOf('b').key]);
    await flush();
    expect(t.started).toEqual([id(1), id(2), id(3)]);
  });

  it('reads the parts of a job again when it is picked to run: a switch flipped while it was queued sends it to wait for the keys its graph now names', async () => {
    const flipped = { on: false };
    const t = setup({
      absent: [partOf('b-cpu').key],
      act: (job) => (job === id(1) ? 'hold' : 'done'),
      parts: (model) => (model === 'b' ? [partOf(flipped.on ? 'b-cpu' : 'b')] : []),
    });
    t.add(1, { model: 'a' });
    t.add(2, { model: 'b' }); // queued with the held key of the GPU encoder
    await flush();
    expect(t.state(2)).toBe('queued');

    flipped.on = true; // «CPU» flipped: the graph now names the other key, which is not in memory
    t.release(id(1));
    await flush();

    expect(t.started).toEqual([id(1)]);
    expect(t.state(2)).toBe('waiting_model');
    expect(t.jobs.findById(id(2))?.waitingFor).toMatchObject({
      kind: 'model',
      keys: [partOf('b-cpu').key],
    });
  });

  it('counts the spell per turn across a cancel, a failure and a clear with its undo, and ends when nothing is live', async () => {
    const holding = new Set([id(1), id(4), id(5)]);
    const t = setup({
      act: (job) => (job === id(2) ? failure('other') : holding.has(job) ? 'hold' : 'done'),
    });
    t.add(1, { turnId: 'trn_aaaaaaaaaa' });
    t.add(2, { turnId: 'trn_aaaaaaaaaa' });
    t.add(3, { turnId: 'trn_bbbbbbbbbb' });
    await flush();
    expect(t.scheduler.cancel(id(3))).toBe(true);
    t.add(4, { turnId: 'trn_bbbbbbbbbb' }); // enqueued while the spell is live: the same spell
    t.release(id(1));
    await flush();

    expect(t.scheduler.status().spell).toMatchObject({
      total: 4,
      done: 1,
      failed: 1,
      cancelled: 1,
    });
    expect(
      t.scheduler
        .status()
        .turns.map((turn) => [turn.turnId, turn.total, turn.done, turn.failed, turn.cancelled]),
    ).toEqual([
      ['trn_aaaaaaaaaa', 2, 1, 1, 0],
      ['trn_bbbbbbbbbb', 2, 0, 0, 1],
    ]);
    t.release(id(4));
    await flush();
    expect(t.scheduler.status().spell).toBeNull();

    t.add(5); // nothing else is live: a new spell begins, and job 5 holds the lane
    t.add(6);
    await flush();
    expect(t.scheduler.cancelPending()).toEqual([id(6)]); // the clear: job 6 is cancelled
    t.add(7); // the undo of the clear resubmits it as a new job of the same spell
    await flush();
    expect(t.scheduler.status().spell).toMatchObject({ total: 3, done: 0, cancelled: 1 });
    t.release(id(5));
    await flush();
    expect(t.scheduler.status().spell).toBeNull();
  });
});

describe('a switch of model at the job’s own turn', () => {
  it('a job that loads its parts applies the switch first, inside its own load item', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
    });
    t.add(1, { model: 'b' });
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.memory.switched.map((one) => one.after)).toEqual([0, 1]); // before the load, and again as the job starts: a no-op then
    expect(t.memory.asked.map((act) => act.act)).toEqual(['load']); // the release came before the load
  });

  it('a job that finds its parts held applies it before its run, and a job on no part asks nothing', async () => {
    const t = setup({ parts: (model) => (model === 'none' ? [] : [partOf(model)]) });
    t.add(1, { model: 'a' });
    t.add(2, { model: 'none' });
    await flush();

    expect(t.started).toEqual([id(1), id(2)]);
    expect(t.memory.switched).toEqual([{ keys: [partOf('a').key], by: 'a', after: 0 }]);
  });
});
