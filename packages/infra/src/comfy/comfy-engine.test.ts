import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { makeHeldGraph } from './held-graph.ts';
import { releaseGraph } from './load-graph.ts';
import { buildPostProcessJob } from './postprocess-graphs.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';
import { TEST_LOADERS } from './testing/loader-table.ts';

import type { ComfyFixture, FakeComfy } from './testing/fake-comfy-server.ts';
import type { EngineJob, EnginePostJob } from '@onart/contracts';
import type { EngineProgress, EngineSupervisor } from '@onart/core';

const roots: string[] = [];

const fixture = async (name: string): Promise<ComfyFixture> =>
  JSON.parse(
    await readFile(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8'),
  ) as ComfyFixture;

/** A supervisor stand-in: the engine "runs" on the fake's port. */
const standIn = (port: number): EngineSupervisor & { stops: number } => {
  const supervisor = {
    stops: 0,
    ensureRunning: () => Promise.resolve({ port }),
    stop: () => {
      supervisor.stops += 1;
      return Promise.resolve();
    },
    restart: () => Promise.resolve({ port }),
    status: () => ({ kind: 'comfy', state: 'ready' as const, model: null, port }),
  };
  return supervisor;
};

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

/** An engine dir with the recorded output files in place, and a job over the fixture's graph. */
const prepare = async (recorded: ComfyFixture) => {
  const root = await mkdtemp(join(tmpdir(), 'comfy-engine-'));
  roots.push(root);
  const engineDir = join(root, 'engine');
  await mkdir(join(engineDir, 'output'), { recursive: true });
  for (const name of JSON.stringify(recorded.history).match(/onart-rec_\d+_\.png/g) ?? []) {
    await writeFile(join(engineDir, 'output', name), 'png');
  }
  const image = (recorded.graph['1'] as { inputs: { image: string } }).inputs.image;
  const data = Buffer.from(`source of ${image}`);
  const source = join(root, 'source.png');
  await writeFile(source, data);
  const job: EngineJob = {
    jobId: 'job_0123456789',
    engine: 'comfy',
    payload: recorded.graph,
    inputs: [{ name: image, sha256: sha256(data), source }],
  };
  return { engineDir, job, image, data };
};

let fake: FakeComfy | undefined;
let engines: { close(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(engines.map((engine) => engine.close()));
  engines = [];
  await fake?.close();
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 5 })),
  );
  fake = undefined;
});

const setup = async (name: string, extra: Partial<Parameters<typeof makeComfyEngine>[0]> = {}) => {
  const recorded = await fixture(name);
  fake = await startFakeComfy(recorded);
  const prepared = await prepare(recorded);
  const supervisor = standIn(fake.port);
  const engine = makeComfyEngine({
    supervisor,
    engineDir: prepared.engineDir,
    clientId: 'studio-client',
    loaders: TEST_LOADERS,
    ...extra,
  });
  const progress: EngineProgress[] = [];
  engines.push(engine);
  return { recorded, fake, engine, supervisor, progress, ...prepared };
};

const failure = (promise: Promise<unknown>): Promise<AppError> =>
  promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(AppError);
      return error as AppError;
    },
  );

describe('makeComfyEngine against recorded ComfyUI v0.40.0 exchanges', () => {
  it('stages the input by name, posts our ids, and returns the saved file (LoadImage → SaveImage)', async () => {
    const { engine, job, engineDir, image, data, progress } = await setup('load-save');

    const result = await engine.run(job, new AbortController().signal, (p) => progress.push(p));

    expect(result.outputs).toEqual([
      { node: '2', path: join(engineDir, 'output', 'onart-rec_00001_.png'), folder: 'output' },
    ]);
    expect(result.cachedNodes).toEqual([]);
    expect(await readFile(join(engineDir, 'input', image))).toEqual(data);
    const post = fake?.requests.find((request) => request.path === '/prompt');
    expect(post?.body).toMatchObject({ client_id: 'studio-client', prompt: job.payload });
    expect((post?.body as { prompt_id: string }).prompt_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(progress).toContainEqual({ phase: 'running', node: '2', nodeType: 'SaveImage' });
  });

  it('runs a post-processing procedure: stages the source, posts its graph, returns the file', async () => {
    const { engine, job, engineDir, data, progress } = await setup('load-save');
    const input = job.inputs[0];
    if (input === undefined) {
      throw new Error('no input');
    }
    const post: EnginePostJob = {
      jobId: 'job_0123456789',
      kind: 'upscale-2048',
      input: { name: `${input.sha256}.png`, sha256: input.sha256, source: input.source },
      source: { width: 1024, height: 1280 },
      target: { width: 1638, height: 2048 },
    };

    const result = await engine.postProcess(post, new AbortController().signal, (p) =>
      progress.push(p),
    );

    expect(await readFile(join(engineDir, 'input', `${input.sha256}.png`))).toEqual(data);
    const posted = fake?.requests.find((request) => request.path === '/prompt');
    expect(posted?.body).toMatchObject({
      prompt: makeHeldGraph(TEST_LOADERS).heldGraph(buildPostProcessJob(post).payload),
    });
    expect(result.outputs.map((output) => output.folder)).toEqual(['output']);
  });

  it('reports model loading for a loader node and the tile steps of the upscale', async () => {
    const { engine, job, progress } = await setup('upscale');

    await engine.run(job, new AbortController().signal, (p) => progress.push(p));

    expect(progress).toContainEqual({
      phase: 'loading',
      node: '2',
      nodeType: 'UpscaleModelLoader',
    });
    const steps = progress.filter(
      (p) => p.nodeType === 'ImageUpscaleWithModel' && p.step !== undefined,
    );
    expect(steps.map((p) => `${String(p.step)}/${String(p.steps)}`)).toEqual(['1/2', '2/2']);
    expect(new Set(progress.map((p) => JSON.stringify(p))).size).toBe(progress.length);
  });

  it('cancels a running job with /queue delete and /interrupt by prompt_id', async () => {
    const { engine, job } = await setup('interrupt');
    const controller = new AbortController();

    const error = await failure(
      engine.run(job, controller.signal, (p) => {
        if (p.step !== undefined) {
          controller.abort();
        }
      }),
    );

    expect(error.code).toBe('CANCELLED');
    const promptId = (
      fake?.requests.find((r) => r.path === '/prompt')?.body as { prompt_id: string }
    ).prompt_id;
    expect(fake?.requests).toContainEqual({
      method: 'POST',
      path: '/interrupt',
      body: { prompt_id: promptId },
    });
    expect(fake?.requests).toContainEqual({
      method: 'POST',
      path: '/queue',
      body: { delete: [promptId] },
    });
  });

  it('maps an OOM execution_error to ENGINE_FAILED kind oom', async () => {
    const { engine, job } = await setup('oom');
    const error = await failure(engine.run(job, new AbortController().signal, () => undefined));
    expect(error.code).toBe('ENGINE_FAILED');
    expect(error.message).toBe('the GPU ran out of memory in ImageUpscaleWithModel (node 3)');
    expect(error.details).toEqual({
      kind: 'oom',
      node: '3',
      nodeType: 'ImageUpscaleWithModel',
      exceptionType: 'torch.OutOfMemoryError',
    });
  });

  it('turns a refused graph (a missing model) into one human line, kind other', async () => {
    const { engine, job } = await setup('invalid');
    const error = await failure(engine.run(job, new AbortController().signal, () => undefined));
    expect(error.code).toBe('ENGINE_FAILED');
    expect(error.details).toMatchObject({
      kind: 'other',
      node: '2',
      reason: 'prompt_outputs_failed_validation',
    });
    expect(error.message).toMatch(
      /^the engine refused the graph: UpscaleModelLoader \(node 2\): model_name: 'missing-model.pth' not in/,
    );
  });

  it('fails with ENGINE_UNAVAILABLE when the socket drops mid-job', async () => {
    const { engine, job } = await setup('interrupt');
    const error = await failure(
      engine.run(job, new AbortController().signal, (p) => {
        if (p.step !== undefined) {
          fake?.dropSockets();
        }
      }),
    );
    expect(error.code).toBe('ENGINE_UNAVAILABLE');
  });

  it('does not submit when the signal is already aborted, or while another job runs', async () => {
    const { engine, job } = await setup('load-save');
    const aborted = AbortSignal.abort();
    expect((await failure(engine.run(job, aborted, () => undefined))).code).toBe('CANCELLED');
    const first = engine.run(job, new AbortController().signal, () => undefined);
    expect(
      (await failure(engine.run(job, new AbortController().signal, () => undefined))).code,
    ).toBe('CONFLICT');
    await first;
    expect(fake?.requests.filter((r) => r.path === '/prompt')).toHaveLength(1);
  });

  it('refuses an input whose source changed since it was hashed', async () => {
    const { engine, job } = await setup('load-save');
    const changed = {
      ...job,
      inputs: job.inputs.map((input) => ({ ...input, sha256: 'a'.repeat(64) })),
    };
    const error = await failure(engine.run(changed, new AbortController().signal, () => undefined));
    expect(error.code).toBe('INVALID_INPUT');
    expect(fake?.requests.filter((r) => r.path === '/prompt')).toHaveLength(0);
  });

  it('frees by reading the held parts and releasing them, reports its state from the supervisor without asking the engine, and stops through the supervisor', async () => {
    const { engine, supervisor } = await setup('load-save');
    await engine.free();
    expect(fake?.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'GET /onart/memory',
    ]);
    expect(engine.state()).toMatchObject({ state: 'ready', port: fake?.port });
    expect(fake?.requests).toHaveLength(1); // the state asked nobody
    await engine.stop();
    expect(supervisor.stops).toBe(1);
  });

  it('reads a stopped engine as holding nothing with no call, and a starting one as unknown', async () => {
    let state: 'stopped' | 'starting' = 'stopped';
    const supervisor: EngineSupervisor = {
      ...standIn(0),
      status: () => ({ kind: 'comfy', state, model: null }),
    };
    const { engine } = await setup('load-save', { supervisor });
    await expect(engine.memory?.()).resolves.toEqual({
      held: [],
      untracked: [],
      reservedBytes: 0,
      allocatedBytes: 0,
    });
    expect(fake?.requests).toEqual([]);
    state = 'starting';
    await expect(engine.memory?.()).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
  });

  it('releases held parts with the Release prompt, then POST /onart/free, and never ComfyUI /free', async () => {
    const { engine } = await setup('load-save');
    const keys = ['diffusion:0123456789abcdef'] as const;
    await engine.release?.(keys);
    const paths = fake?.requests.map((request) => `${request.method} ${request.path}`) ?? [];
    expect(paths).toContain('POST /onart/free');
    expect(paths.indexOf('POST /onart/free')).toBeGreaterThan(paths.indexOf('POST /prompt'));
    expect(paths).not.toContain('POST /free');
    expect(fake?.requests.find((request) => request.path === '/prompt')?.body).toMatchObject({
      prompt: releaseGraph([...keys]),
    });
  });

  it('is ENGINE_UNAVAILABLE when nothing listens', async () => {
    const { engine, job } = await setup('load-save');
    await fake?.close();
    fake = undefined;
    const error = await failure(engine.run(job, new AbortController().signal, () => undefined));
    expect(error.code).toBe('ENGINE_UNAVAILABLE');
  });
});

const promptIdOf = (): string =>
  (fake?.requests.find((r) => r.path === '/prompt')?.body as { prompt_id: string }).prompt_id;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('cancelling', () => {
  it('defers an abort during POST /prompt until it answers, then deletes and interrupts', async () => {
    const { engine, job } = await setup('interrupt');
    const gate = fake?.holdPrompt();
    const controller = new AbortController();

    const running = failure(engine.run(job, controller.signal, () => undefined));
    await gate?.arrived; // the POST is in and held, however long a loaded PC took to send it
    controller.abort();
    await sleep(150);
    expect(fake?.requests.filter((r) => r.path === '/queue' || r.path === '/interrupt')).toEqual(
      [],
    );
    gate?.release();

    expect((await running).code).toBe('CANCELLED');
    expect(fake?.requests).toContainEqual({
      method: 'POST',
      path: '/queue',
      body: { delete: [promptIdOf()] },
    });
    expect(fake?.requests).toContainEqual({
      method: 'POST',
      path: '/interrupt',
      body: { prompt_id: promptIdOf() },
    });
  });

  it('cancels before the socket is open: nothing is staged, connected or posted', async () => {
    const { engine, job, supervisor, engineDir, image } = await setup('load-save');
    let release: () => void = () => undefined;
    const starting = new Promise<void>((done) => {
      release = done;
    });
    const ensureRunning = supervisor.ensureRunning.bind(supervisor);
    supervisor.ensureRunning = async () => {
      await starting;
      return ensureRunning();
    };
    const controller = new AbortController();

    const running = failure(engine.run(job, controller.signal, () => undefined));
    controller.abort();
    release();

    expect((await running).code).toBe('CANCELLED');
    expect(fake?.connections()).toBe(0);
    expect(fake?.requests.filter((r) => r.path === '/prompt')).toHaveLength(0);
    await expect(readFile(join(engineDir, 'input', image))).rejects.toThrow();
  });

  it('ends the run as cancelled when the prompt leaves the queue without an interrupted message', async () => {
    const { engine, job } = await setup('interrupt');
    fake?.silenceInterrupt();
    const controller = new AbortController();

    const error = await failure(
      engine.run(job, controller.signal, (p) => {
        if (p.step !== undefined) {
          controller.abort();
        }
      }),
    );

    expect(error.code).toBe('CANCELLED');
    expect(fake?.requests.some((r) => r.method === 'GET' && r.path === '/queue')).toBe(true);
  });
});

describe('the shared WebSocket', () => {
  it('serves two jobs over one connection and one client id', async () => {
    const { engine, job } = await setup('load-save');

    await engine.run(job, new AbortController().signal, () => undefined);
    await engine.run(job, new AbortController().signal, () => undefined);

    expect(fake?.connections()).toBe(1);
    const clients = fake?.requests
      .filter((r) => r.path === '/prompt')
      .map((r) => (r.body as { client_id: string }).client_id);
    expect(clients).toEqual(['studio-client', 'studio-client']);
  });

  it('reconnects for the next job after the socket dropped, under a fresh client id', async () => {
    const { engine, job } = await setup('load-save');
    await engine.run(job, new AbortController().signal, () => undefined);

    fake?.dropSockets();
    await sleep(100);
    const result = await engine.run(job, new AbortController().signal, () => undefined);

    expect(result.outputs).toHaveLength(1);
    expect(fake?.connections()).toBe(2);
    const clients = fake?.requests
      .filter((r) => r.path === '/prompt')
      .map((r) => (r.body as { client_id: string }).client_id);
    expect(clients?.[0]).toBe('studio-client');
    expect(clients?.[1]).not.toBe('studio-client');
  });
});
