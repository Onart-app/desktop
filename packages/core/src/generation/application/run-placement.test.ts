import { MAIN_WORKSPACE_ID } from '@onart/contracts';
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

import type {
  GenerationRequest,
  Project,
  ResolvedJob,
  RunPlacement,
  Thread,
} from '@onart/contracts';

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

/** A studio of fakes whose one adapter records the placement each `buildJob` got. */
const setup = (placement?: (job: ResolvedJob) => RunPlacement, quants?: Record<string, string>) => {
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
  const engine = makeFakeEngine('fake', {
    writeOutput: (path, job) => {
      const payload = job.payload as { width: number; height: number };
      files.addImage(path, { sha256: path, format: 'png', ...payload });
    },
  });
  const fake = makeFakeAdapter(undefined, quants === undefined ? undefined : FAKE_SOURCES);
  const placements: (RunPlacement | undefined)[] = [];
  const adapters = makeAdapterRegistry([
    {
      manifest: fake.manifest,
      buildJob: (job, given) => {
        placements.push(given);
        return fake.buildJob(job, given);
      },
    },
  ]);
  const engines = makeEngineRegistry([
    { engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false },
  ]);
  const tracker = makeJobTracker({ jobs, bus, clock });
  const runJob = makeRunJob({
    ...{ jobs, tracker, adapters, engines, projects, threads, bus, clock },
    saveFrame: makeSaveFrame({ frames, files, ids, clock }),
    placement,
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
    chosenVariants: () => quants ?? {},
  });
  const settle = async (): Promise<void> => {
    while (scheduler.status().running !== null || scheduler.status().queued > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { submit, settle, placements, jobs, engine };
};

describe('where the movable parts run', () => {
  it('hands the adapter the placement read at run time, and keeps it out of the job and the key', async () => {
    let device: RunPlacement['textEncoder'] = 'gpu';
    const { submit, settle, placements, jobs, engine } = setup(() => ({ textEncoder: device }));

    await submit(REQUEST);
    await settle();
    device = 'cpu';
    await submit(REQUEST);
    await settle();

    expect(placements).toEqual([{ textEncoder: 'gpu' }, { textEncoder: 'cpu' }]);
    const [first, second] = jobs.records;
    expect(second?.key).toBe(first?.key);
    expect(second?.resolved).toEqual({ ...first?.resolved, jobId: second?.job.id });
    expect(JSON.stringify(engine.calls.runs)).not.toContain('cpu');
  });

  it('asks about the job itself, so the placement can follow its encoder variant', async () => {
    const seen: (string | undefined)[] = [];
    const cpuOnlyForBf16 = (job: ResolvedJob): RunPlacement => {
      const variant = job.files?.textEncoder?.variant;
      seen.push(variant);
      return { textEncoder: variant === 'bf16' ? 'cpu' : 'gpu' };
    };

    const bf16 = setup(cpuOnlyForBf16, { textEncoder: 'bf16' });
    await bf16.submit(REQUEST);
    await bf16.settle();
    const int8 = setup(cpuOnlyForBf16);
    await int8.submit(REQUEST);
    await int8.settle();

    expect(seen).toEqual(['bf16', undefined]);
    expect(bf16.placements).toEqual([{ textEncoder: 'cpu' }]);
    expect(int8.placements).toEqual([{ textEncoder: 'gpu' }]);
  });

  it('builds the job with no placement when the studio gives none', async () => {
    const { submit, settle, placements } = setup();
    await submit(REQUEST);
    await settle();
    expect(placements).toEqual([undefined]);
  });
});
