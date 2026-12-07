import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { StudioEventSchema, SystemStatusSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';

import { waitFor } from '@onart/contracts/testing';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, onSide } from './testing/studio-world.ts';

import type { EngineSetupFactory } from './engines.ts';
import type { StudioApp } from './create-app.ts';
import type { ApiContract, GenerationRequest, GpuStatus, Job } from '@onart/contracts';
import type { GpuProbe, Timers } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-queue-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

interface Options {
  stepMs?: number;
  failStub?: () => { kind: 'oom' | 'cuda' | 'other' } | undefined;
  /** What nvidia-smi would report; mutate `reading` to change it. */
  gpu?: { reading: GpuStatus | null };
  /** Makes the fake `comfy` engine a GPU engine, so the VRAM gate applies to its model. */
  comfyOnGpu?: boolean;
  /** Awaited after each step of a stub job: a test holds the job at a step. */
  afterStep?: (step: number) => Promise<void>;
}

/** Timers that run nothing until a test fires them. */
const makeHandTimers = (): Timers & { fire(): void } => {
  const armed = new Map<number, () => void>();
  let next = 0;
  return {
    after: (_ms, run) => {
      next += 1;
      const id = next;
      armed.set(id, run);
      return () => armed.delete(id);
    },
    fire: () => {
      for (const [id, run] of [...armed]) {
        armed.delete(id);
        run();
      }
    },
  };
};

const startStudio = async (options: Options = {}) => {
  const engines: EngineSetupFactory = (context) => {
    const engineDir = join(context.dataDir, 'engine');
    return Promise.resolve({
      registry: makeEngineRegistry([
        {
          engine: makeFakeComfyEngine(engineDir),
          version: 'fake comfy',
          lock: 'lock.test',
          usesGpu: options.comfyOnGpu === true,
        },
        {
          engine: makeStubEngine({
            engineDir,
            ...(options.stepMs === undefined ? {} : { stepMs: options.stepMs }),
            ...(options.failStub === undefined ? {} : { fail: options.failStub }),
            ...(options.afterStep === undefined ? {} : { afterStep: options.afterStep }),
          }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const reading = options.gpu ?? { reading: null };
  const gpu: GpuProbe = { read: () => Promise.resolve(reading.reading) };
  const timers = makeHandTimers();
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu,
    timers,
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client: Client = clientFor(studio.url);
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('no sandbox');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'queue' });
  const submit = (extra: Partial<GenerationRequest>) =>
    client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      ...extra,
    });
  return { studio, client, submit, timers };
};

const jobsOf = async (client: Client, turnId: `trn_${string}`): Promise<Job[]> =>
  (await client.jobs.list({ turnId })).reverse();

const allEnded = async (client: Client, turnId: `trn_${string}`): Promise<boolean> =>
  (await jobsOf(client, turnId)).every((job) => TERMINAL_JOB_STATES.includes(job.state));

describe('pause and resume', () => {
  it('holds the queue on pause, releases it on resume and announces queue.status', async () => {
    const { client, submit, studio } = await startStudio({ stepMs: 40 });
    await client.queue.pause();
    const result = await submit({ seeds: [1] });

    expect(await client.queue.status()).toMatchObject({ paused: true, queued: 1, running: null });
    expect((await jobsOf(client, result.turnId)).map((job) => job.state)).toEqual(['queued']);

    expect((await client.queue.resume()).paused).toBe(false);
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');
    expect((await jobsOf(client, result.turnId)).map((job) => job.state)).toEqual(['done']);
    const types = studio.events.readAfter(0).map((event) => StudioEventSchema.parse(event).type);
    expect(types).toContain('queue.status');
  });

  it('interrupts the running job on pause: it waits first with no error, and resume makes it and the rest in order', async () => {
    const { client, submit, studio } = await startStudio({ stepMs: 80 });
    const result = await submit({ seeds: [1, 2] });
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to start');

    await client.queue.pause();
    await waitFor(async () => (await client.queue.status()).running === null, 'the engine to stop');

    const waiting = await jobsOf(client, result.turnId);
    expect(waiting.map((job) => [job.state, job.attempts])).toEqual([
      ['queued', 0],
      ['queued', 0],
    ]);
    expect(waiting.every((job) => job.error === undefined)).toBe(true);
    expect(await client.queue.status()).toMatchObject({ paused: true, queued: 2 });

    await client.queue.resume();
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');
    expect((await jobsOf(client, result.turnId)).map((job) => job.state)).toEqual(['done', 'done']);
    const updates = studio.events
      .readAfter(0)
      .map((event) => StudioEventSchema.parse(event))
      .flatMap((event) => (event.type === 'job.updated' ? [event.data.state] : []));
    expect(updates).not.toContain('cancelled');
    expect(updates).not.toContain('failed');
  });
});

describe('cancel', () => {
  it('cancels a whole turn: the waiting jobs at once, the running one through the engine', async () => {
    const { client, submit } = await startStudio({ stepMs: 80 });
    const result = await submit({ seeds: [1, 2, 3] });
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to start');

    const answer = await client.jobs.cancel({ turnId: result.turnId });

    expect(answer.cancelled.sort()).toEqual([...result.jobIds].sort());
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');
    expect((await jobsOf(client, result.turnId)).map((job) => job.state)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(await client.queue.status()).toMatchObject({ running: null, queued: 0 });
  });
});

describe('a new request', () => {
  it('announces each job as the list gives it, its prompt line included', async () => {
    const { client, submit, studio } = await startStudio();
    await client.queue.pause();
    const result = await submit({ seeds: [1, 2], prompt: 'a red coin\non a table' });

    const announced = studio.events
      .readAfter(0)
      .map((event) => StudioEventSchema.parse(event))
      .flatMap((event) =>
        event.type === 'job.updated' && result.jobIds.includes(event.data.id) ? [event.data] : [],
      );
    expect(announced.map((job) => job.prompt)).toEqual(['a red coin', 'a red coin']);
    const listed = await jobsOf(client, result.turnId);
    expect(announced).toEqual(announced.map((job) => listed.find((entry) => entry.id === job.id)));
  });
});

describe('skip', () => {
  it('ends the running frame from the steps done, refuses the waiting job, and leaves both to finish as done', async () => {
    const gate = Promise.withResolvers<undefined>();
    const released = { value: false };
    const reached = Promise.withResolvers<undefined>();
    const { client, submit } = await startStudio({
      afterStep: (step) => {
        if (step !== 2 || released.value) {
          return Promise.resolve();
        }
        reached.resolve(undefined);
        return gate.promise;
      },
    });
    const result = await submit({ seeds: [1, 2], advanced: { steps: 6 } });
    const [running = 'job_0000000000', waiting = 'job_0000000000'] = result.jobIds;
    await reached.promise;

    const answer = await client.jobs.skip({ id: running });
    const refused = await refusalOf(client.jobs.skip({ id: waiting }));
    released.value = true;
    gate.resolve(undefined);
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');

    expect(answer).toEqual({ stepsDone: 3, stepsTotal: 6 });
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'skip-not-running' } });
    const ended = await jobsOf(client, result.turnId);
    expect(ended.map((job) => job.state)).toEqual(['done', 'done']);
    const frames = await Promise.all(
      ended.map((job) => client.frames.get({ id: job.frameId ?? 'frm_0000000000' })),
    );
    expect(frames.map((frame) => frame.origin === 'generated' && frame.stepsDone)).toEqual([
      3,
      undefined,
    ]);
  });
});

describe('queue.clear', () => {
  it('cancels every turn that has not started, lets the running one finish and answers the undo in order', async () => {
    const { client, submit } = await startStudio({ stepMs: 150 });
    const running = await submit({ seeds: [7], prompt: 'the one that runs' });
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to start');
    const second = await submit({ seeds: [11, 12], prompt: 'second\nline two' });
    const third = await submit({ seeds: [21], prompt: 'third' });
    const fourth = await submit({ seeds: [31, 32], prompt: 'fourth', negative: 'blur' });
    // every job of the queue names its turn, wherever it is read
    expect((await jobsOf(client, second.turnId)).map((job) => job.prompt)).toEqual([
      'second',
      'second',
    ]);

    const answer = await client.queue.clear();

    const generated = answer.turns.flatMap((turn) => (turn.kind === 'generate' ? [turn] : []));
    expect(generated).toHaveLength(answer.turns.length);
    expect(generated.map((turn) => [turn.turnId, turn.seeds, turn.request.prompt])).toEqual([
      [second.turnId, [11, 12], 'second\nline two'],
      [third.turnId, [21], 'third'],
      [fourth.turnId, [31, 32], 'fourth'],
    ]);
    expect(generated[2]?.request.negative).toBe('blur');
    for (const result of [second, third, fourth]) {
      expect((await jobsOf(client, result.turnId)).map((job) => job.state)).toEqual(
        result.jobIds.map(() => 'cancelled'),
      );
    }
    await waitFor(() => allEnded(client, running.turnId), 'the turn to end');
    expect((await jobsOf(client, running.turnId)).map((job) => job.state)).toEqual(['done']);
    expect(await client.queue.status()).toMatchObject({ running: null, queued: 0 });
    expect(await client.queue.clear()).toEqual({ turns: [] });
  });
});

describe('a request of several seeds', () => {
  it('lands as one card of four versions whose main is the first to finish', async () => {
    const { client, submit } = await startStudio();
    const { turnId, jobIds } = await submit({ seeds: [1, 2, 3, 4], prompt: 'four of a kind' });
    await waitFor(() => allEnded(client, turnId), 'the request to end');

    const jobs = await jobsOf(client, turnId);
    expect(jobs.every((job) => job.state === 'done' && job.batch === true)).toBe(true);
    expect(new Set(jobs.map((job) => job.cardId)).size).toBe(1);
    const all = (await client.frames.list({ turnId })).items;
    expect(all).toHaveLength(4);
    expect(new Set(all.map((frame) => frame.cardId)).size).toBe(1);
    expect(all.filter((frame) => frame.main !== false)).toHaveLength(1);
    const first = jobs[0]?.frameId;
    expect(first).toBeDefined();
    const gallery = (await client.frames.list({ turnId, versions: 'main' })).items;
    expect(gallery.map((frame) => frame.id)).toEqual([first]);
    expect(gallery[0]).toMatchObject({ versionCount: 4 });
    expect(jobIds).toHaveLength(4);
  });
});

describe('generate.more', () => {
  it('raises a queued request, and puts the seeds a clear took off back into the same request', async () => {
    const { client, submit } = await startStudio({ stepMs: 150 });
    await submit({ seeds: [7], prompt: 'the one that runs' });
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to start');
    const second = await submit({ seeds: [11, 12], prompt: 'second' });

    const raised = await client.generate.more({ turnId: second.turnId, count: 2 });

    expect(raised.turnId).toBe(second.turnId);
    expect(raised.jobIds).toHaveLength(2);
    expect(await jobsOf(client, second.turnId)).toHaveLength(4);
    const cleared = await client.queue.clear();
    const entry = cleared.turns.find((turn) => turn.turnId === second.turnId);
    expect(entry?.kind === 'generate' ? entry.seeds : []).toHaveLength(4);

    const back = await client.generate.more({ turnId: second.turnId, seeds: [11, 12] });

    expect(back.turnId).toBe(second.turnId);
    expect((await jobsOf(client, second.turnId)).map((job) => job.state)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'cancelled',
      'queued',
      'queued',
    ]);
  });

  it('answers NOT_FOUND for the other side’s turn and stores nothing there', async () => {
    const { client, submit } = await startStudio({ stepMs: 150 });
    const session = await client.anonymous.start();
    const inSession = onSide(client, 'session');
    const thread = await inSession.threads.ensure({ projectId: session.projectId, slug: 'main' });
    const theirs = await inSession.generate.submit({
      projectId: session.projectId,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      seeds: [1, 2],
    });
    const own = await submit({ seeds: [3] });

    const refused = await refusalOf(
      onSide(client, 'normal').generate.more({ turnId: theirs.turnId, count: 1 }),
    );

    expect(refused).toMatchObject({ code: 'NOT_FOUND' });
    expect(await inSession.jobs.list({ turnId: theirs.turnId })).toHaveLength(2);
    expect(await jobsOf(client, own.turnId)).toHaveLength(1);
  });
});

describe('the GPU gate and system.status', () => {
  it('holds a GPU model job in waiting_gpu until VRAM is free and the poll fires', async () => {
    const gpu = { reading: { name: 'GPU', totalMb: 12288, freeMb: 1000, foreign: [] } };
    const { client, submit, timers } = await startStudio({ gpu, comfyOnGpu: true });
    const result = await submit({
      model: 'qwen-image-2.1',
      mode: 't2i',
      profile: 'sketch',
      seeds: [1],
    });

    await waitFor(
      async () => (await jobsOf(client, result.turnId))[0]?.state === 'waiting_gpu',
      'the job to wait for the GPU',
    );
    expect(await client.queue.status()).toMatchObject({ queued: 0, waitingGpu: 1 });

    gpu.reading = { ...gpu.reading, freeMb: 9000 };
    timers.fire();
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');
    expect((await jobsOf(client, result.turnId))[0]?.state).toBe('done');
  });

  it('reports the GPU reading and the free space of the data drive', async () => {
    const gpu = {
      reading: { name: 'GPU', totalMb: 12288, freeMb: 6500, foreign: [{ pid: 42, name: 'a.exe' }] },
    };
    const { client } = await startStudio({ gpu });

    const status = SystemStatusSchema.parse(await client.system.status());

    expect(status.gpu).toEqual(gpu.reading);
    // the PC's RAM beside the GPU: whole-machine totals from the OS
    expect(status.memory?.totalMb).toBeGreaterThan(0);
    expect(status.memory?.freeMb).toBeLessThanOrEqual(status.memory?.totalMb ?? 0);
    const data = status.disks.find((disk) => disk.holds.includes('data'));
    expect(data).toMatchObject({ holds: expect.arrayContaining(['data', 'sandbox']) as unknown });
    expect(data?.freeMb).toBeGreaterThan(0);
  });
});

describe('system.free and system.stopEngine', () => {
  it('unloads what a job loaded, names it, and stops the engine that ran it', async () => {
    const { client, submit } = await startStudio();
    expect(await client.system.free()).toEqual({ freed: [] });
    expect(await client.system.stopEngine()).toEqual({ stopped: [] });

    // The stop took the stub's parts out of memory: an agent's submit waits for the load it names.
    await client.memory.load({ targets: [{ model: 'stub' }], to: 'vram' });
    const result = await submit({ seeds: [1] });
    await waitFor(() => allEnded(client, result.turnId), 'the turn to end');

    expect(await client.system.free()).toEqual({ freed: ['stub'] });
    expect(await client.system.free()).toEqual({ freed: [] });
    expect(await client.system.stopEngine()).toEqual({ stopped: ['stub'] });
    expect(await client.system.stopEngine()).toEqual({ stopped: [] });
  });
});
