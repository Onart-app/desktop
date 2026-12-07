import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  FrameSchema,
  FrameSidecarSchema,
  JobSchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';
import { makeAdapterRegistry, makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildAdapterRegistry } from './adapters.ts';
import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { generatedFrames } from './testing/generated-frames.ts';
import { noGpu } from './testing/no-gpu.ts';
import { stubWithHub } from './testing/world/model-files.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { AdapterRegistry } from '@onart/core';
import type { EngineSetupFactory } from './engines.ts';
import type { RunningStudio, StudioApp } from './create-app.ts';
import type { ApiContract, GeneratedFrame, GenerationRequest, Job } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

let dataDir: string;
let scratch: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-gen-'));
  scratch = mkdtempSync(join(tmpdir(), 'server-gen-files-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

interface Harness {
  readonly app: StudioApp;
  readonly studio: RunningStudio;
  readonly client: Client;
  readonly comfy: FakeComfyEngine;
  readonly project: { id: `prj_${string}`; outputRoot: { win: string } };
  readonly thread: { id: `thr_${string}` };
}

interface Options {
  stepMs?: number;
  /** The grid the stub draws in (its manifest's `multipleOf`); absent: the stub's own 8. */
  stubGrid?: number;
}

/** The static registry with the stub drawing in `grid`. */
const registryWithStubGrid = (grid: number): AdapterRegistry => {
  const all = buildAdapterRegistry({ mode: 'dev' }).list();
  return makeAdapterRegistry(
    all.map((adapter) =>
      adapter.manifest.id === 'stub' ? { ...adapter, manifest: stubWithHub(grid) } : adapter,
    ),
  );
};

/** A studio with the real stub engine and a fake `comfy` engine: both adapters run for real. */
const startStudio = async (options: Options = {}): Promise<Harness> => {
  let comfy: FakeComfyEngine | undefined;
  const engines: EngineSetupFactory = (context) => {
    const engineDir = join(context.dataDir, 'engine');
    comfy = makeFakeComfyEngine(engineDir);
    return Promise.resolve({
      registry: makeEngineRegistry([
        { engine: comfy, version: 'fake comfy', lock: 'lock.test', usesGpu: false },
        {
          engine: makeStubEngine({
            engineDir,
            ...(options.stepMs === undefined ? {} : { stepMs: options.stepMs }),
          }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu: noGpu,
    ...(options.stubGrid === undefined ? {} : { adapters: registryWithStubGrid(options.stubGrid) }),
    // the Qwen files are not on this disk: the submit guard has its own test (generation-variants-api.test.ts)
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url);
  const [project] = await client.projects.list();
  if (project === undefined || comfy === undefined) {
    throw new Error('no sandbox or engine');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'red-scarf' });
  return { app, studio, client, comfy, project, thread };
};

const request = (h: Harness, extra: Partial<GenerationRequest>): GenerationRequest =>
  ({
    projectId: h.project.id,
    threadId: h.thread.id,
    prompt: 'a yellow coin',
    ...extra,
  }) as GenerationRequest;

/** Waits until every job of the turn has ended (done, failed, cancelled or cached). */
const finished = async (client: Client, turnId: `trn_${string}`): Promise<Job[]> => {
  for (let tries = 0; tries < 1000; tries += 1) {
    const jobs = await client.jobs.list({ turnId });
    if (jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
      return jobs.reverse();
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the jobs did not finish');
};

/** Submits, waits for the jobs and lists the turn's frames oldest first. */
const run = async (
  h: Harness,
  extra: Partial<GenerationRequest>,
): Promise<{
  jobs: Job[];
  frames: GeneratedFrame[];
  result: ReturnType<typeof SubmitResultSchema.parse>;
}> => {
  const result = SubmitResultSchema.parse(await h.client.generate.submit(request(h, extra)));
  const jobs = await finished(h.client, result.turnId);
  const { items } = await h.client.frames.list({ turnId: result.turnId });
  return { jobs, frames: generatedFrames(items.reverse()), result };
};

const pngSize = (path: string): { width: number; height: number } => {
  const bytes = readFileSync(path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

/** One case per adapter, run by the same code below: model, a mode with no input, its size. */
const ADAPTERS = [
  {
    model: 'stub',
    mode: 'pattern',
    profile: 'sketch',
    aspect: '4:5',
    size: [228, 285],
    short: 'stub',
  },
  {
    model: 'qwen-image-2.1',
    mode: 't2i',
    profile: 'sketch',
    aspect: '4:5',
    size: [688, 860],
    short: 'qwen21',
  },
] as const;

describe.each(ADAPTERS)('both adapters take one path: $model', (adapter) => {
  it('submits, runs, files frames with human names and a sidecar of the real PNG size', async () => {
    const h = await startStudio();

    const { jobs, frames, result } = await run(h, {
      model: adapter.model,
      mode: adapter.mode,
      profile: adapter.profile,
      aspect: adapter.aspect,
      seeds: [201, 202],
    });

    expect(result.cached).toEqual([]);
    expect(jobs.map((job) => JobSchema.parse(job).state)).toEqual(['done', 'done']);
    expect(frames).toHaveLength(2);
    const [first] = frames;
    expect(FrameSchema.parse(first)).toEqual(first);
    const root = h.project.outputRoot.win;
    const name = `red-scarf_${adapter.short}_${adapter.profile}_s201`;
    expect(first?.files.image.win).toBe(join(root, `${name}.png`));
    expect(first).toMatchObject({
      model: adapter.model,
      seed: 201,
      width: adapter.size[0],
      height: adapter.size[1],
      status: 'active',
    });
    // The recorded size is the PNG's own, read from the file the studio wrote.
    expect(pngSize(first?.files.image.win ?? '')).toEqual({
      width: adapter.size[0],
      height: adapter.size[1],
    });
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(join(root, `${name}.json`), 'utf8')),
    );
    expect(sidecar).toMatchObject({ id: first?.id, key: first?.key, width: adapter.size[0] });
    expect(first?.warnings).toEqual([]);
  });
});

describe("the model's own knobs", () => {
  const stub: Partial<GenerationRequest> = {
    model: 'stub',
    mode: 'pattern',
    profile: 'sketch',
    seeds: [601],
  };

  it("lists the stub's knobs, and a knob moved off its default makes another frame whose sidecar records it", async () => {
    const h = await startStudio();
    const models = await h.client.models.list();
    expect(models.find((model) => model.id === 'stub')?.knobs).toHaveLength(3);

    const plain = await run(h, stub);
    const moved = await run(h, { ...stub, advanced: { params: { palette: 'cool', grain: 0.5 } } });

    expect(moved.frames[0]?.key).not.toBe(plain.frames[0]?.key);
    const root = h.project.outputRoot.win;
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(join(root, `red-scarf_stub_sketch_s601_v2.json`), 'utf8')),
    );
    expect(sidecar).toMatchObject({ params: { palette: 'cool', grain: 0.5 } });
  });

  it("answers a value equal to the knob's own with the frame already made, and leaves out what the knob does not take, with a warning", async () => {
    const h = await startStudio();
    await run(h, stub);

    const same = await run(h, { ...stub, advanced: { params: { grain: 0.25, palette: 'warm' } } });
    expect(same.result.cached).toHaveLength(1);

    const stale = await run(h, { ...stub, advanced: { params: { palette: 'neon', gone: 1 } } });
    expect(stale.result.cached).toHaveLength(1);
    expect(stale.result.warnings).toHaveLength(2);
  });
});

describe('exact sizes: the saved frame is the size asked, whatever grid the model draws in', () => {
  it.each([
    [8, 1920, 1080],
    [8, 400, 300],
    [64, 1920, 1080],
    [64, 400, 300],
    [64, 301, 199],
  ])('a stub on a grid of %i saves %i×%i exactly', async (grid, width, height) => {
    const h = await startStudio({ stubGrid: grid });

    const { frames } = await run(h, {
      model: 'stub',
      mode: 'pattern',
      profile: 'sketch',
      aspect: { width, height },
      seeds: [501],
    });

    const [frame] = frames;
    expect(frame).toMatchObject({ width, height, warnings: [] });
    expect(pngSize(frame?.files.image.win ?? '')).toEqual({ width, height });
    expect(
      await h.client.generate.size({ model: 'stub', mode: 'pattern', aspect: { width, height } }),
    ).toMatchObject({
      width,
      height,
      warnings: [],
    });
  });

  it('lays a tile on its lattice: 16:9 at a typed «Розмір» is the exact ratio', async () => {
    const h = await startStudio({ stubGrid: 64 });

    const { frames } = await run(h, {
      model: 'stub',
      mode: 'pattern',
      profile: 'sketch',
      aspect: '16:9',
      size: 1024,
      seeds: [502],
    });

    expect(frames[0]).toMatchObject({ width: 1360, height: 765 });
    expect(pngSize(frames[0]?.files.image.win ?? '')).toEqual({ width: 1360, height: 765 });
  });
});

describe('failures, refusals and the engine lifecycle', () => {
  it('does not start an engine at launch, only for the first job that needs it', async () => {
    const h = await startStudio();
    await h.client.system.status();
    expect(h.comfy.calls.ensureRunning).toBe(0);

    await run(h, { model: 'qwen-image-2.1', mode: 't2i', profile: 'sketch', seeds: [1] });

    expect(h.comfy.calls.ensureRunning).toBe(1);
  });

  it('on stop cancels the running job and stops the engines before the database closes', async () => {
    const h = await startStudio({ stepMs: 100 });
    const result = await h.client.generate.submit(
      request(h, { model: 'stub', mode: 'pattern', seeds: [1, 2] }),
    );
    while (
      (await h.client.jobs.get({ id: result.jobIds[0] ?? 'job_0000000000' })).state !== 'running'
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    await h.app.stop();

    expect(h.comfy.calls.stopped).toBe(1);
    // The cancelled states were written before the database closed: a new run reads them.
    const next = await startStudio();
    const jobs = await next.client.jobs.list({ turnId: result.turnId });
    expect(jobs.map((job) => job.state)).toEqual(['cancelled', 'cancelled']);
  });
});

describe('postprocess.run through the server (stub engine, no GPU)', () => {
  /** Runs the 2048 upscale of a frame, waits, and answers the job and the child frame. */
  const upscale = async (h: Harness, frameId: GeneratedFrame['id']) => {
    const result = SubmitResultSchema.parse(
      await h.client.postprocess.run({ kind: 'upscale-2048', frameId }),
    );
    const [job] = await finished(h.client, result.turnId);
    const { items } = await h.client.frames.list({ turnId: result.turnId });
    return { result, job, child: items[0] };
  };

  it('makes a 2048 child frame of the source: parent link, own sidecar, human name', async () => {
    const h = await startStudio();
    const {
      frames: [source],
    } = await run(h, {
      model: 'stub',
      mode: 'pattern',
      profile: 'detail',
      aspect: '4:5',
      seeds: [7],
    });
    if (source === undefined) {
      throw new Error('no source frame');
    }
    expect(source).toMatchObject({ width: 916, height: 1145 });

    const { result, job, child } = await upscale(h, source.id);

    expect(result).toMatchObject({ cached: [], warnings: [] });
    expect(job).toMatchObject({ state: 'done', mode: 'upscale-2048', model: 'stub', attempts: 1 });
    expect(child).toMatchObject({
      parentId: source.id,
      mode: 'upscale-2048',
      model: 'stub',
      seed: 7,
      threadId: h.thread.id,
      status: 'active',
      width: 1638,
      height: 2048,
      engineVersion: 'stub 1',
    });
    const dir = h.project.outputRoot.win;
    expect(child?.files.image.win).toBe(join(dir, 'red-scarf_stub_detail_s7_2048.png'));
    expect(pngSize(child?.files.image.win ?? '')).toEqual({ width: 1638, height: 2048 });
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(join(dir, 'red-scarf_stub_detail_s7_2048.json'), 'utf8')),
    );
    expect(sidecar).toMatchObject({ id: child?.id, parentId: source.id, width: 1638 });
    // The source's files are untouched; the child is a version of its card, and the main. The turn is a
    // post-processing turn in the thread's feed.
    expect(child).toMatchObject({ cardId: source.id });
    expect(await h.client.frames.get({ id: source.id })).toEqual({
      ...source,
      main: false,
      versionCount: 2,
    });
    const { turns } = await h.client.threads.get({ id: h.thread.id });
    expect(turns.at(-1)).toMatchObject({
      kind: 'postprocess',
      request: { frameId: source.id, kind: 'upscale-2048' },
    });
  });

  it('whitens a Qwen frame with no engine call: a child of the same size, filed by sharp', async () => {
    const h = await startStudio();
    const {
      frames: [source],
    } = await run(h, {
      model: 'qwen-image-2.1',
      mode: 't2i',
      profile: 'sketch',
      aspect: '4:5',
      seeds: [7],
    });
    if (source === undefined) {
      throw new Error('no source frame');
    }

    const result = SubmitResultSchema.parse(
      await h.client.postprocess.run({ kind: 'whiten', frameId: source.id }),
    );
    const [job] = await finished(h.client, result.turnId);
    const { items } = await h.client.frames.list({ turnId: result.turnId });

    expect(job).toMatchObject({ state: 'done', mode: 'whiten', model: 'qwen-image-2.1' });
    expect(h.comfy.posts).toEqual([]); // no engine job was asked for
    expect(items[0]).toMatchObject({
      parentId: source.id,
      mode: 'whiten',
      width: 688,
      height: 860,
      transparent: false,
      engineVersion: 'sharp',
    });
    expect(pngSize(items[0]?.files.image.win ?? '')).toEqual({ width: 688, height: 860 });
  });

  it("runs on the engine of the frame's model: a Qwen frame goes to the comfy engine", async () => {
    const h = await startStudio();
    const {
      frames: [source],
    } = await run(h, {
      model: 'qwen-image-2.1',
      mode: 't2i',
      profile: 'sketch',
      aspect: '4:5',
      seeds: [7],
    });
    if (source === undefined) {
      throw new Error('no source frame');
    }
    expect(source).toMatchObject({ width: 688, height: 860 });

    const { job, child } = await upscale(h, source.id);

    expect(job?.state).toBe('done');
    expect(h.comfy.posts).toHaveLength(1);
    expect(h.comfy.posts[0]).toMatchObject({
      kind: 'upscale-2048',
      source: { width: 688, height: 860 },
      target: { width: 1638, height: 2048 },
      input: { name: `${source.imageSha256}.png`, source: source.files.image.win },
    });
    expect(child).toMatchObject({ width: 1638, height: 2048, model: 'qwen-image-2.1' });
    expect(child?.files.image.win).toMatch(/red-scarf_qwen21_sketch_s7_2048\.png$/);
    expect(child).toMatchObject({ engineVersion: 'fake comfy' });
  });
});
