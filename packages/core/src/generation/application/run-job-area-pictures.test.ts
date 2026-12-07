import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeResolveImages, makeSaveFrame } from '../../frames/index.ts';
import { makeLoraCatalog } from '../../loras/index.ts';
import { DEFAULT_QUEUE_SETTINGS, makeJobTracker, makeScheduler } from '../../queue/index.ts';
import { makeFakeLaneDeps } from '../../queue/testing/index.ts';
import {
  makeFakeAdapter,
  makeFakeEngine,
  makeFakeGpu,
  makeFixedClock,
  makeManualTimers,
  makeMemoryAreaPictures,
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
import { areaPictureFiles } from './area-pictures.ts';
import { makeRunJob } from './run-job.ts';
import { makeSubmitGeneration } from './submit-generation.ts';

import type { AreaPictures } from './area-pictures.ts';
import type { EngineOutputFile } from '../../engines/index.ts';
import type { AreaPicture, GenerationRequest, Project, Thread } from '@onart/contracts';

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
  force: true,
};

/** The two pictures the fake adapter's graph lists when asked, and the temporary files the fake engine reports for them. */
const LISTED: AreaPicture[] = [
  { node: '9000', pass: 'detail', area: 1, role: 'crop' },
  { node: '9001', pass: 'detail', area: 1, role: 'redraw' },
];
const TEMP = (node: string): EngineOutputFile => ({
  node,
  path: `E:\\engine\\tmp\\temp\\${node}.png`,
  folder: 'temp',
});

/** A studio of fakes: the engine reports its previews before the saved file, the adapter lists them when asked. */
const setup = (areaPictures?: AreaPictures) => {
  const clock = makeFixedClock('2026-10-18T12:00:00.000Z');
  const ids = makeSequentialIds();
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const jobs = makeMemoryJobs();
  const frames = makeMemoryFrames();
  const files = makeMemoryFrameFiles();
  const inner = makeFakeEngine('fake', {
    writeOutput: (path, job) => {
      const payload = job.payload as { width: number; height: number };
      files.addImage(path, { sha256: path, format: 'png', ...payload });
    },
  });
  const engine = {
    ...inner,
    run: async (...args: Parameters<typeof inner.run>) => {
      const result = await inner.run(...args);
      return { ...result, outputs: [TEMP('9000'), TEMP('9001'), ...result.outputs] };
    },
  };
  const fake = makeFakeAdapter();
  const asked: (true | undefined)[] = [];
  const adapters = makeAdapterRegistry([
    {
      manifest: fake.manifest,
      buildJob: (job, _placement, options) => {
        asked.push(options?.pictures);
        return {
          ...fake.buildJob(job),
          ...(options?.pictures === true ? { pictures: LISTED } : {}),
        };
      },
    },
  ]);
  const engines = makeEngineRegistry([
    { engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false },
  ]);
  const tracker = makeJobTracker({ jobs, bus, clock });
  const failures: unknown[] = [];
  const runJob = makeRunJob({
    ...{ jobs, tracker, adapters, engines, projects, threads, bus, clock },
    saveFrame: makeSaveFrame({ frames, files, ids, clock }),
    areaPictures,
    onAreaPicturesFailed: (_id, error) => failures.push(error),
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
    ...{ projects, threads, jobs, frames, adapters, engines, ids, clock, bus },
    turns: makeMemoryTurns(),
    resolveImages: makeResolveImages({ frames, assets: makeMemoryAssets() }),
    resolveLoras: makeLoraCatalog({
      files: makeMemoryLoraFiles(),
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      folders: () => [],
    }).resolve,
    seeds: makeScriptedSeeds(100),
    enqueue: scheduler.enqueue,
    chosenVariants: () => ({}),
  });
  const settle = async (): Promise<void> => {
    while (scheduler.status().running !== null || scheduler.status().queued > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { submit, settle, jobs, asked, failures };
};

describe('the pictures of the area passes at run time', () => {
  it('keeps them under the frame once it is saved from the output file', async () => {
    const store = makeMemoryAreaPictures();
    const { submit, settle, jobs, asked } = setup(store);
    await submit(REQUEST);
    await settle();

    const row = jobs.records[0];
    expect(row?.job.state).toBe('done');
    expect(asked).toEqual([true]);
    const kept = store.kept.get(row?.job.frameId ?? 'frm_none');
    expect(kept?.jobId).toBe(row?.job.id);
    expect(kept?.pictures.map(({ pass, area, role }) => [pass, area, role])).toEqual([
      ['detail', 1, 'crop'],
      ['detail', 1, 'redraw'],
    ]);
  });

  it('ends the job done with its frame when the store cannot keep them', async () => {
    const failing: AreaPictures = {
      keep: () => Promise.reject(new Error('disk full')),
      list: () => Promise.resolve({ pictures: [] }),
    };
    const { submit, settle, jobs, failures } = setup(failing);
    await submit(REQUEST);
    await settle();

    expect(jobs.records[0]?.job.state).toBe('done');
    expect(jobs.records[0]?.job.frameId).toBeDefined();
    expect(failures).toHaveLength(1);
  });

  it('asks the adapter for none while no store is wired', async () => {
    const { submit, settle, jobs, asked } = setup();
    await submit(REQUEST);
    await settle();

    expect(jobs.records[0]?.job.state).toBe('done');
    expect(asked).toEqual([undefined]);
  });

  it('hands over each listed picture the engine reported a temporary file for, with its area box and without its text', () => {
    const box = { x: 1, y: 2, width: 30, height: 40, prompt: 'a red car' };
    const files = areaPictureFiles(
      LISTED,
      [TEMP('9001'), { ...TEMP('9000'), folder: 'output' }],
      [box],
    );
    expect(files).toEqual([
      {
        pass: 'detail',
        area: 1,
        role: 'redraw',
        box: { x: 1, y: 2, width: 30, height: 40 },
        from: 'E:\\engine\\tmp\\temp\\9001.png',
      },
    ]);
  });
});
