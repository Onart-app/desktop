import { describe, expect, it } from 'vitest';

import { DEFAULT_QUEUE_SETTINGS } from '../domain/queue-settings.ts';
import { failure, flush, gpu, id, partOf, setup } from '../../testing/scheduler-fixture.ts';

describe('the order of the lane', () => {
  it('runs one job at a time: the user before agents, FIFO among equals, a whole batch ranked', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1, { author: 'agent:x', priority: 5 });
    t.add(2, { author: 'agent:x', priority: 5 });
    t.add(3);
    t.add(4);
    await flush();

    expect(t.started).toEqual([id(3)]);
    expect(t.scheduler.status()).toMatchObject({
      paused: false,
      running: id(3),
      queued: 3,
      waitingGpu: 0,
      llm: [],
    });
    for (const n of [3, 4, 1, 2]) {
      t.release(id(n));
      await flush();
    }
    expect(t.started).toEqual([id(3), id(4), id(1), id(2)]);
    expect(t.scheduler.status()).toMatchObject({ running: null, queued: 0 });
  });

  it('announces queue changes once each', async () => {
    const t = setup();
    t.add(1);
    await flush();

    const statuses = t.bus.events.flatMap((event) =>
      event.type === 'queue.status' ? [event.data] : [],
    );
    expect(statuses.map((status) => [status.running, status.queued])).toEqual([
      [null, 1],
      [id(1), 0],
      [null, 0],
    ]);
  });
});

describe('the GPU gate', () => {
  it('holds a job in waiting_gpu until enough VRAM is free, looking again every poll', async () => {
    const t = setup({ gpu: gpu(2000) });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('waiting_gpu');
    expect(t.scheduler.status()).toMatchObject({ running: null, queued: 0, waitingGpu: 1 });
    expect(t.started).toEqual([]);

    t.timers.advance(DEFAULT_QUEUE_SETTINGS.gatePollMs);
    await flush();
    expect(t.state(1)).toBe('waiting_gpu');
    expect(t.probe.reads).toBe(2);

    t.probe.reading = gpu(9000);
    t.timers.advance(DEFAULT_QUEUE_SETTINGS.gatePollMs);
    await flush();
    expect(t.state(1)).toBe('done');
    expect(t.scheduler.status().waitingGpu).toBe(0);
    expect(t.bus.events.some((event) => event.type === 'gpu.status')).toBe(true);
  });

  it('parks the auto helper when its VRAM covers the lack, then lets the frame go; a helper that is not auto is left, and the frame waits', async () => {
    const parkable = setup({ gpu: gpu(2000), llmMb: 9000, llmParkable: true });
    parkable.add(1);
    await flush();
    expect(parkable.state(1)).toBe('done');
    const parks = parkable.memory.asked.filter((act) => act.act === 'park');
    expect(parks).toHaveLength(1);
    expect(parks[0]).toMatchObject({ keys: ['llm'], cause: { kind: 'room', by: 'a' } });

    const placed = setup({ gpu: gpu(2000), llmMb: 9000 });
    placed.add(1);
    await flush();
    expect(placed.state(1)).toBe('waiting_gpu');
    expect(placed.memory.asked).toEqual([]);

    // it would not cover the lack: nothing is parked for nothing
    const small = setup({ gpu: gpu(1000), llmMb: 1000, llmParkable: true });
    small.add(1);
    await flush();
    expect(small.state(1)).toBe('waiting_gpu');
    expect(small.memory.asked).toEqual([]);
  });

  it("parks the auto helper before a frame that would run split beside it, on the user's figures; a small model's frame and a helper with a call queued are left", async () => {
    // 24 GB card, gemma 12B Q6_K 10.7 GB in VRAM, Qwen-Image 13.5 GB with 4.9 GB of it in VRAM, 8 GB free: the gate's 4 GB is
    // free, but the frame's largest part and its working room (13.5 + 1.5 GB) do not fit beside the helper
    const lead = {
      gpuTotalMb: 24576,
      llmMb: 10956,
      llmParkable: true,
      parts: (model: string) => [partOf(model)],
    };
    const big = setup({ ...lead, gpu: gpu(8000), partMb: { sizeMb: 13824, vramMb: 4900 } });
    big.add(1);
    await flush();
    expect(big.state(1)).toBe('done');
    expect(big.memory.asked.filter((act) => act.act === 'park')).toHaveLength(1);
    expect(big.memory.asked[0]).toMatchObject({ keys: ['llm'], cause: { kind: 'room', by: 'a' } });

    const small = setup({ ...lead, gpu: gpu(6500), partMb: { sizeMb: 6920, vramMb: 6920 } });
    small.add(1);
    await flush();
    expect(small.state(1)).toBe('done');
    expect(small.memory.asked).toEqual([]);

    // a call is queued: the lane holds no frame, so nothing is parked for it
    const called = setup({ ...lead, gpu: gpu(8000), partMb: { sizeMb: 13824, vramMb: 4900 } });
    const lease = called.scheduler.withGpu(() => new Promise<void>(() => undefined), {
      lease: { id: 'llm_0000000001', kind: 'prompt', label: 'x', author: 'user' },
    });
    lease.catch(() => undefined);
    called.add(1);
    await flush();
    expect(called.state(1)).toBe('queued');
    expect(called.memory.asked).toEqual([]);
  });

  it('a detail run after a fix run: the encoder on the card is no free room, so the helper parks before the sampler; a part fixed to VRAM that cannot fit fails room.fixed before the engine', async () => {
    // 24 GB card: the helper 4588 MB and the job's 6019 MB encoder on it, 12 GB free, Qwen-Image 13 571 MB to load from RAM.
    // The engine's own count (size x1.1 + 1.5 GB = 16.4 GB) is not met beside them: the helper's 4588 MB covers the lack.
    const evidence = {
      gpuTotalMb: 24576,
      gpu: gpu(12000),
      llmMb: 4588,
      parts: (model: string) => [partOf(model)],
    };
    const parkable = setup({
      ...evidence,
      llmParkable: true,
      partMb: { sizeMb: 13571, vramMb: 0 },
    });
    parkable.add(1);
    await flush();
    expect(parkable.state(1)).toBe('done');
    expect(parkable.memory.asked.filter((act) => act.act === 'park')).toHaveLength(1);

    // the diffusion model is fixed to VRAM and the helper is not the studio's to park: no fit, no split, no wait
    const fixed = setup({ ...evidence, partMb: { sizeMb: 13571, vramMb: 0, placement: 'vram' } });
    fixed.add(1);
    await flush();
    expect(fixed.state(1)).toBe('failed');
    expect(fixed.started).toEqual([]);
    expect(fixed.memory.asked).toEqual([]);
  });

  it('an out-of-memory recovery parks the auto helper too, before the retry', async () => {
    const t = setup({
      act: (_job, attempt) => (attempt === 1 ? failure('oom') : 'done'),
      parts: (model) => [partOf(model)],
      llmMb: 9000,
      llmParkable: true,
    });
    t.add(1);
    await flush();
    expect(t.state(1)).toBe('done');
    expect(t.memory.asked.map((act) => act.act)).toEqual(['offload', 'park']);
  });

  it('skips the gate for a CPU engine and without nvidia-smi', async () => {
    const t = setup({ gpu: gpu(100), cpuModels: ['c'] });
    t.add(1, { model: 'c' });
    await flush();
    expect(t.state(1)).toBe('done');
    expect(t.probe.reads).toBe(0);

    const t2 = setup({ gpu: null });
    t2.add(1);
    await flush();
    expect(t2.state(1)).toBe('done');
  });

  it('can be cancelled while it waits', async () => {
    const t = setup({ gpu: gpu(10) });
    t.add(1);
    await flush();

    expect(t.scheduler.cancel(id(1))).toBe(true);
    expect(t.state(1)).toBe('cancelled');
    expect(t.scheduler.status()).toMatchObject({ queued: 0, waitingGpu: 0 });
  });

  it('waits with the LLM as its holder and unloads nothing; a job whose parts are in RAM goes with 4 400 MB free', async () => {
    const t = setup({ gpu: gpu(1000), llmMb: 8000, parts: (model) => [partOf(model)] });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('waiting_gpu');
    const waitingFor = t.jobs.findById(id(1))?.waitingFor;
    expect(waitingFor?.kind === 'room' ? waitingFor.room.holders.map((h) => h.who) : []).toContain(
      'llm',
    );
    expect(t.memory.asked.filter((act) => act.act !== 'load')).toEqual([]);

    t.probe.reading = gpu(4400);
    t.timers.advance(DEFAULT_QUEUE_SETTINGS.gatePollMs);
    await flush();
    expect(t.state(1)).toBe('done');
  });
});

describe('stopEngines (the explicit command)', () => {
  it('stops an engine whoever started it (a hand load, no job), naming only the kinds that were up', async () => {
    const t = setup();
    expect(await t.scheduler.stopEngines()).toEqual([]);
    expect(t.gpuEngine.calls.stopped + t.cpuEngine.calls.stopped).toBe(0); // nothing up: nothing called

    await t.gpuEngine.ensureRunning(); // what the bridge's `hold` does for a hand load
    expect(await t.scheduler.stopEngines()).toEqual(['gpu']);
    expect(t.gpuEngine.calls.stopped).toBe(1);
    expect(t.cpuEngine.calls.stopped).toBe(0);
    expect(await t.scheduler.stopEngines()).toEqual([]);
    expect(t.gpuEngine.calls.stopped).toBe(1);
  });

  it('calls off the restart of a failed engine without naming it as up', async () => {
    const t = setup();
    t.gpuEngine.state = () => ({ kind: 'gpu', state: 'failed', model: null });
    expect(await t.scheduler.stopEngines()).toEqual([]);
    expect(t.gpuEngine.calls.stopped).toBe(1);
  });

  it('refuses with CONFLICT while a job runs, and reports an engine that would not stop', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();
    await expect(t.scheduler.stopEngines()).rejects.toMatchObject({ code: 'CONFLICT' });
    t.scheduler.pause();
    t.release(id(1));
    await flush();
    await t.gpuEngine.ensureRunning();
    t.gpuEngine.stop = () => Promise.reject(new Error('stuck'));
    await expect(t.scheduler.stopEngines()).rejects.toMatchObject({ code: 'ENGINE_FAILED' });
  });
});

describe('startEngines (the explicit command)', () => {
  it('brings the engine up after the running job with no job of its own, and a stop then reaches it', async () => {
    const t = setup({ act: () => 'hold' });
    const entry = { engine: t.gpuEngine, version: 'v', lock: 'l', usesGpu: true };
    t.add(1);
    await flush();
    const starting = t.scheduler.startEngines([entry]);
    await flush();
    expect(t.gpuEngine.calls.ensureRunning).toBe(0); // it waits for the running job
    t.release(id(1));
    expect(await starting).toEqual(['gpu']);
    expect(t.gpuEngine.calls.ensureRunning).toBe(1);
    expect(t.started).toEqual([id(1)]);
    expect(await t.scheduler.stopEngines()).toEqual(['gpu']);
  });
});

describe('retries', () => {
  let t: ReturnType<typeof setup> | undefined;
  it.each([
    // OOM: every engine part moves to RAM, nothing is released, the job runs once more in its place
    { kind: 'oom', started: 2, state: 'done', acts: ['offload'], stopped: 0 },
    // a sticky CUDA error: the engine process stops and its parts leave memory; no reload, even under «Автоматично», also
    // for the frame queued behind: it waits for an act, no Load item runs
    {
      kind: 'cuda',
      started: 1,
      state: 'waiting_model',
      acts: ['engine-exit'],
      stopped: 1,
      behind: 'waiting_model',
    },
    // not-loaded: a part memory showed held when the run began; the change of memory that came after the park must not
    // release the job at once (the first run's change bumps the epoch during the run)
    { kind: 'not-loaded', started: 1, state: 'waiting_model', acts: [], stopped: 0 },
    { kind: 'other', started: 1, state: 'failed', acts: [], stopped: 0 },
    // stalled: one step ran long with no word on a live engine: the job fails, the engine keeps running, no retry
    { kind: 'stalled', started: 1, state: 'failed', acts: [], stopped: 0 },
  ])(
    'a $kind failure ends in $state, never in a silent retry, and its memory acts are $acts',
    async ({ kind, started, state, acts, stopped, behind }) => {
      t = setup({
        act: (_job, attempt) => {
          if (attempt > 1) {
            return 'done';
          }
          if (kind === 'not-loaded') {
            t?.memory.changed();
          }
          return failure(kind);
        },
        parts: (model) => [partOf(model)],
        auto: { diffusion: true },
      });
      t.add(1);
      if (behind !== undefined) {
        t.add(2);
      }
      await flush();

      expect(t.started).toHaveLength(started);
      expect(t.state(1)).toBe(state);
      if (behind !== undefined) {
        expect(t.state(2)).toBe(behind);
      }
      expect(t.memory.asked.map((act) => act.act)).toEqual(acts);
      expect(t.gpuEngine.calls).toMatchObject({ stopped });
    },
  );

  it('hears an engine exit the queue did not cause: the frames wait, and under «Автоматично» no Load item brings the parts back', async () => {
    const t = setup({
      act: () => 'hold',
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
    });
    t.add(1);
    t.add(2);
    t.add(3);
    await flush();
    expect(t.scheduler.status().running).toBe(id(1));

    t.memory.engineStopped('crash'); // the supervisor saw the process die; the scheduler was not asked
    t.release(id(1)); // the lane frees: a Load item queued by the sweep would run now
    await flush();

    expect([t.state(2), t.state(3)]).toEqual(['waiting_model', 'waiting_model']);
    expect(t.memory.asked.map((act) => act.act)).toEqual(['engine-exit']);
    expect(t.jobs.findById(id(2))?.waitingFor).toMatchObject({ kind: 'model', auto: false }); // no load is on its way
  });

  it('fails after the second error, with the error as the engine reported it', async () => {
    const t = setup({ act: () => failure('oom') });
    t.add(1);
    await flush();

    expect(t.started).toEqual([id(1), id(1)]);
    expect(t.jobs.findById(id(1))).toMatchObject({ state: 'failed', error: failure('oom') });
  });

  it('keeps a failure that is not the engine’s and runs the next job', async () => {
    const t = setup({
      act: (job) => (job === id(1) ? { code: 'INTERNAL', message: 'bug' } : 'done'),
    });
    t.add(1);
    t.add(2);
    await flush();

    expect([t.state(1), t.state(2)]).toEqual(['failed', 'done']);
  });
});

describe('cancel and stop', () => {
  it('removes a waiting job and aborts the running one', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();

    expect(t.scheduler.cancel(id(2))).toBe(true);
    expect(t.state(2)).toBe('cancelled');
    expect(t.scheduler.cancel(id(1))).toBe(true);
    await flush();
    expect(t.state(1)).toBe('cancelled');
    expect(t.scheduler.cancel(id(1))).toBe(false);
    expect(t.scheduler.cancel(id(9))).toBe(false);
    expect(t.scheduler.status()).toMatchObject({ running: null, queued: 0 });
  });

  it('cancels every job that has not started in one step, in lane order, and lets the running one go on', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2, { author: 'agent:x', priority: 5 });
    t.add(3);
    t.add(4);
    await flush();
    const before = t.bus.events.filter((event) => event.type === 'queue.status').length;

    expect(t.scheduler.cancelPending()).toEqual([id(3), id(4), id(2)]);

    expect([t.state(1), t.state(2), t.state(3), t.state(4)]).toEqual([
      'running',
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(t.scheduler.status()).toMatchObject({ running: id(1), queued: 0, waitingGpu: 0 });
    expect(t.bus.events.filter((event) => event.type === 'queue.status')).toHaveLength(before + 1);
    expect(t.scheduler.cancelPending()).toEqual([]);
    t.release(id(1));
    await flush();
    expect(t.state(1)).toBe('done');
  });

  it('cancels what waits, aborts what runs, and cancels a job enqueued afterwards', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();

    await t.scheduler.stop();

    expect([t.state(1), t.state(2)]).toEqual(['cancelled', 'cancelled']);
    t.add(3);
    expect(t.state(3)).toBe('cancelled');
    expect(t.timers.pending()).toBe(0);
  });

  it('ends a job cancelled while its engine stops after a CUDA error, and never runs it again', async () => {
    const t = setup({ act: (_job, attempt) => (attempt === 1 ? failure('cuda') : 'done') });
    let finishStop = (): void => undefined;
    t.gpuEngine.stop = () =>
      new Promise<void>((resolve) => {
        finishStop = resolve;
      });
    t.add(1);
    await flush();
    expect(t.scheduler.status().running).toBe(id(1));

    expect(t.scheduler.cancel(id(1))).toBe(true);
    finishStop();
    await flush();

    expect(t.state(1)).toBe('cancelled');
    expect(t.started).toEqual([id(1)]);
    expect(t.scheduler.status()).toMatchObject({ running: null, queued: 0 });
  });

  it('ends a job as cancelled when stop lands while its engine restarts', async () => {
    const t = setup({ act: (_job, attempt) => (attempt === 1 ? failure('cuda') : 'done') });
    let finishRecovery = (): void => undefined;
    t.gpuEngine.stop = () =>
      new Promise<void>((resolve) => {
        finishRecovery = resolve;
      });
    t.add(1);
    await flush();

    const stopped = t.scheduler.stop();
    finishRecovery();
    await stopped;

    expect(t.state(1)).toBe('cancelled');
    expect(t.started).toEqual([id(1)]);
    expect(t.scheduler.status()).toMatchObject({ running: null, queued: 0 });
  });

  it('survives a run that throws: the job fails and the next one runs', async () => {
    const t = setup({ act: (job) => (job === id(1) ? 'throw' : 'done') });
    t.add(1);
    t.add(2);
    await flush();

    expect(t.jobs.findById(id(1))).toMatchObject({
      state: 'failed',
      error: { code: 'INTERNAL', message: 'The job failed unexpectedly' },
    });
    expect(t.state(2)).toBe('done');
    expect(t.errors).toHaveLength(1);
  });
});
