import { createHash } from 'node:crypto';

import { AppError, FrameSidecarSchema, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeResolveImages, makeSaveFrame } from '../../frames/index.ts';
import { makeLoraCatalog } from '../../loras/index.ts';
import { DEFAULT_QUEUE_SETTINGS, makeJobTracker, makeScheduler } from '../../queue/index.ts';
import { makeFakeLaneDeps } from '../../queue/testing/index.ts';
import {
  FAKE_SOURCES,
  makeFakeAdapter,
  makeFakeEngine,
  makeFakeGpu,
  makeFixedClock,
  makeManualTimers,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryJobs,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraTriggers,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeScriptedSeeds,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeRunJob } from './run-job.ts';
import { makeSubmitGeneration } from './submit-generation.ts';

import type { MissingFiles } from './ports.ts';
import type { GenerationRequest, Project, Thread } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
};
const REQUEST: GenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
  seeds: [5],
};

interface Options {
  /** Files in variants (the default) or a stub-like model without `sources`. */
  sources?: boolean;
  missingFiles?: MissingFiles;
}

/** `generate.submit` for a fake model with quants, over the full run path, so frames and sidecars exist. */
const setup = (options: Options = {}) => {
  const chosen: Record<string, string> = {};
  const clock = makeFixedClock('2026-10-18T12:00:00.000Z');
  const ids = makeSequentialIds();
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const turns = makeMemoryTurns();
  const jobs = makeMemoryJobs();
  const frames = makeMemoryFrames();
  const files = makeMemoryFrameFiles();
  const engine = makeFakeEngine('fake', {
    writeOutput: (path, job) => {
      const payload = job.payload as { width: number; height: number };
      files.addImage(path, {
        sha256: createHash('sha256').update(path).digest('hex'),
        format: 'png',
        ...payload,
      });
    },
  });
  const adapters = makeAdapterRegistry([
    makeFakeAdapter(undefined, options.sources === false ? undefined : FAKE_SOURCES),
  ]);
  const engines = makeEngineRegistry([
    { engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false },
  ]);
  const tracker = makeJobTracker({ jobs, bus, clock });
  const runJob = makeRunJob({
    ...{ jobs, tracker, adapters, engines, projects, threads, bus, clock },
    saveFrame: makeSaveFrame({ frames, files, ids, clock }),
    onUnexpected: () => undefined,
  });
  const scheduler = makeScheduler({
    ...makeFakeLaneDeps(),
    run: runJob,
    tracker,
    jobs,
    engines,
    engineFor: (model) => engines.get(adapters.get(model)?.manifest.engine ?? ''),
    gpu: makeFakeGpu(null),
    timers: makeManualTimers(),
    clock,
    bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: () => undefined,
  });
  const submit = makeSubmitGeneration({
    ...{ projects, threads, jobs, frames, adapters, engines, ids, clock, bus, turns },
    resolveImages: makeResolveImages({ frames, assets: makeMemoryAssets() }),
    resolveLoras: makeLoraCatalog({
      files: makeMemoryLoraFiles(),
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      folders: () => [],
    }).resolve,
    seeds: makeScriptedSeeds(100),
    enqueue: scheduler.enqueue,
    chosenVariants: () => chosen,
    missingFiles: options.missingFiles,
  });
  const settle = async (): Promise<void> => {
    while (scheduler.status().running !== null || scheduler.status().queued > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { submit, settle, chosen, jobs, turns, frames, files, engine };
};

const filesOf = (record: { resolved: { files?: unknown } } | undefined) => record?.resolved.files;

describe('generate.submit with model variants', () => {
  it('resolves the defaults into the job, with each file sha256, when nothing is chosen', async () => {
    const { submit, jobs } = setup();

    await submit(REQUEST);

    expect(filesOf(jobs.records[0])).toEqual({
      diffusion: { variant: 'int8', sha256: '8'.repeat(64) },
      textEncoder: { variant: 'int8', sha256: 'd'.repeat(64) },
      vae: { variant: 'bf16', sha256: 'e'.repeat(64) },
    });
  });

  it('takes the variant chosen per role at each submit, and a queued job keeps its own', async () => {
    const { submit, chosen, jobs } = setup();

    await submit(REQUEST);
    chosen.diffusion = 'int4';
    chosen.textEncoder = 'bf16';
    await submit(REQUEST);

    expect(filesOf(jobs.records[0])).toMatchObject({ diffusion: { variant: 'int8' } });
    expect(filesOf(jobs.records[1])).toEqual({
      diffusion: { variant: 'int4', sha256: '4'.repeat(64) },
      textEncoder: { variant: 'bf16', sha256: 'c'.repeat(64) },
      vae: { variant: 'bf16', sha256: 'e'.repeat(64) },
    });
  });

  it('files the picture of another variant under another key, and makes it a new job, not a cache hit', async () => {
    const { submit, settle, chosen, jobs, frames, engine } = setup();
    await submit(REQUEST);
    await settle();

    chosen.diffusion = 'bf16';
    const other = await submit(REQUEST);
    await settle();

    expect(other.cached).toEqual([]);
    expect(jobs.records[1]?.key).not.toBe(jobs.records[0]?.key);
    expect(frames.rows).toHaveLength(2);
    expect(engine.calls.runs).toHaveLength(2);
    delete chosen.diffusion;
    const back = await submit(REQUEST);
    expect(back.cached).toHaveLength(1);
  });

  it('writes the model files into the sidecar of the frame it makes', async () => {
    const { submit, settle, chosen, files, frames } = setup();
    chosen.diffusion = 'int4';

    await submit(REQUEST);
    await settle();

    const frame = frames.rows[0];
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(files.disk.get(frame?.files.sidecar.win ?? '')?.text ?? '{}'),
    );
    expect(sidecar).toMatchObject({
      modelFiles: { diffusion: { variant: 'int4', sha256: '4'.repeat(64) } },
    });
  });

  it('falls back to the default for a stale variant, an unknown role, never an error', async () => {
    const { submit, chosen, jobs } = setup();
    chosen.diffusion = 'dropped_in_a_later_manifest';
    chosen.lora = 'x';

    await submit(REQUEST);

    expect(filesOf(jobs.records[0])).toMatchObject({ diffusion: { variant: 'int8' } });
    expect(Object.keys(filesOf(jobs.records[0]) as object)).toEqual([
      'diffusion',
      'textEncoder',
      'vae',
    ]);
  });

  it('gives a model without sources no files at all, and leaves its key alone', async () => {
    const { submit, chosen, jobs } = setup({ sources: false });
    chosen.diffusion = 'int4';

    await submit(REQUEST);

    expect(jobs.records[0]?.resolved).not.toHaveProperty('files');
  });
});

describe('the missing-file guard', () => {
  it('asks once with the job files when some seed must run, and goes on when none is missing', async () => {
    const asked: unknown[][] = [];
    const { submit, jobs } = setup({
      missingFiles: (model, files) => {
        asked.push([model, files]);
        return Promise.resolve([]);
      },
    });

    await submit({ ...REQUEST, seeds: [5, 6] });

    expect(asked).toEqual([['fake-model', filesOf(jobs.records[0])]]);
    expect(jobs.records).toHaveLength(2);
  });

  it('refuses with CONFLICT model-files and stores no turn and no job', async () => {
    const { submit, chosen, jobs, turns } = setup({
      missingFiles: () =>
        Promise.resolve([{ role: 'diffusion', variant: 'int4', name: 'fake_int4.safetensors' }]),
    });
    chosen.diffusion = 'int4';

    const failure = await submit(REQUEST).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe('CONFLICT');
    expect((failure as AppError).details).toEqual({
      reason: 'model-files',
      model: 'fake-model',
      files: [{ role: 'diffusion', variant: 'int4', name: 'fake_int4.safetensors' }],
    });
    expect(jobs.records).toHaveLength(0);
    expect(turns.rows).toHaveLength(0);
  });

  it('does not look when every seed is answered by the cache, and looks again for force', async () => {
    let asks = 0;
    const missing: MissingFiles = () => {
      asks += 1;
      return Promise.resolve([]);
    };
    const { submit, settle } = setup({ missingFiles: missing });
    await submit(REQUEST);
    await settle();
    expect(asks).toBe(1);

    const again = await submit(REQUEST);
    expect(again.cached).toHaveLength(1);
    expect(asks).toBe(1);

    await submit({ ...REQUEST, force: true });
    expect(asks).toBe(2);
  });

  it('does not look for a model without sources', async () => {
    let asks = 0;
    const { submit } = setup({
      sources: false,
      missingFiles: () => {
        asks += 1;
        return Promise.resolve([{ role: 'x', variant: 'y', name: 'z' }]);
      },
    });

    await submit(REQUEST);

    expect(asks).toBe(0);
  });
});
