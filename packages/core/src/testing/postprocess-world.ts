import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { createHash } from 'node:crypto';

import { makeEngineRegistry } from '../engines/index.ts';
import { makeResolveImages, makeSaveFrame, makeSetMain } from '../frames/index.ts';
import { makeAdapterRegistry, makeRunJob, makeSubmitGeneration } from '../generation/index.ts';
import { makeLoraCatalog } from '../loras/index.ts';
import { makeRunLocalPost, makeSubmitPostProcess } from '../postprocess/index.ts';
import { DEFAULT_QUEUE_SETTINGS, makeJobTracker, makeScheduler } from '../queue/index.ts';
import { makeFakeLaneDeps } from '../queue/testing/index.ts';
import {
  fakeImageBytes,
  makeFakeAdapter,
  makeFakeRemoteAdapter,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraTriggers,
  makeFakeEngine,
  makeFakeGpu,
  makeFixedClock,
  makeManualTimers,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryJobs,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeScriptedSeeds,
  makeSequentialIds,
} from './index.ts';

import type { FakeEngine } from './index.ts';
import type { EngineEntry } from '../engines/index.ts';
import type { MissingFiles } from '../generation/index.ts';
import type { ChooseHelper } from '../postprocess/index.ts';
import type { EnginePart } from '../memory/index.ts';
import type {
  DegridMode,
  Frame,
  GeneratedFrame,
  Ground,
  JobId,
  MemoryPartKey,
  Project,
  Thread,
} from '@onart/contracts';

/** The world's project. */
export const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
/** The world's thread. */
export const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'red-scarf',
  createdAt: '2026-10-16T11:00:00.000Z',
};

/** What a world can be told. */
export interface PostProcessOptions {
  /** An empty model registry (of local models): an imported picture then has no model to run on. */
  noModels?: boolean;
  /** A remote model (`fake-remote`, its own engine) beside the local one: a procedure on its frame never reaches that engine. */
  remote?: boolean;
  fail?: () => Error | undefined;
  /** Stands in for the fake pixel step of the local procedures (a failing one, one a test holds). */
  whiten?: (bytes: Uint8Array) => Promise<Uint8Array>;
  /** Hears what the local run tells the composition root (a log that fails too). */
  onUnexpected?: () => void;
  hold?: () => Promise<void> | undefined;
  /**
   * The guard that looks for a procedure's model file on disk. Given, the fake engine is one that loads weights (`usesGpu`),
   * which is what a procedure's file belongs to; absent, the engine loads none and nothing is looked for.
   */
  missingFiles?: MissingFiles;
  /** The helper model of a press, as the studio's catalog would choose it; absent, a job names none. */
  chooseHelper?: ChooseHelper;
  /** The degrid choice of the settings, read at each press; absent, `auto`. */
  degrid?: () => DegridMode;
  /** Reads the ground of a frame filed with none (a whiten's check); absent, a frame with no fact is whitened as it always was. */
  groundOf?: (frame: Frame) => Promise<Ground>;
  /**
   * The parts the procedure's graph loads, none of them in memory, and the «Автоматично» switches the submit reads. Absent: the submit sees no memory.
   */
  memory?: {
    parts: EnginePart[];
    auto?: { diffusion?: boolean; aux?: boolean; llm?: boolean };
  };
}

/** The stores, the fake engine and the registries of a world. */
const stores = (options: PostProcessOptions) => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const files = makeMemoryFrameFiles();
  const sha = (path: string): string => createHash('sha256').update(path).digest('hex');
  /** The picture a generation job of either engine writes: the size its payload asks. */
  const writeOutput = (path: string, job: { payload: unknown }): void => {
    const payload = job.payload as { width: number; height: number };
    files.addImage(path, {
      sha256: sha(path),
      format: 'png',
      width: payload.width,
      height: payload.height,
    });
  };
  const engine: FakeEngine = makeFakeEngine('fake', {
    writeOutput,
    writePostOutput: (path, job) => {
      files.addImage(path, {
        sha256: sha(path),
        format: 'png',
        width: job.target.width,
        height: job.target.height,
      });
    },
    ...(options.fail === undefined ? {} : { fail: options.fail }),
    ...(options.hold === undefined ? {} : { hold: options.hold }),
  });
  const entry: { -readonly [K in keyof EngineEntry]: EngineEntry[K] } = {
    engine,
    version: 'fake 1',
    lock: 'lock.fake',
    usesGpu: options.missingFiles !== undefined,
  };
  const remoteEngine: FakeEngine = makeFakeEngine('fake-remote', { writeOutput });
  const remoteEntry: EngineEntry = {
    engine: remoteEngine,
    version: 'fake remote 1',
    lock: 'fal.queue.1',
    usesGpu: false,
  };
  return {
    clock,
    ids: makeSequentialIds(),
    bus: makeMemoryEventBus(clock),
    projects,
    threads,
    turns: makeMemoryTurns(),
    jobs: makeMemoryJobs(),
    frames: makeMemoryFrames(),
    assets: makeMemoryAssets(),
    files,
    engine,
    remoteEngine,
    adapters: makeAdapterRegistry([
      ...(options.noModels === true ? [] : [makeFakeAdapter()]),
      ...(options.remote === true ? [makeFakeRemoteAdapter()] : []),
    ]),
    engines: makeEngineRegistry(options.remote === true ? [entry, remoteEntry] : [entry]),
    /** Takes the engine out of use, as an install or sync does. */
    suspendEngine: (reason: string, why?: EngineEntry['suspendedReason']): void => {
      entry.suspended = reason;
      entry.suspendedReason = why;
    },
  };
};

type Stores = ReturnType<typeof stores>;

/** The job runner and the scheduler over the stores. */
const queue = (s: Stores) => {
  const { jobs, bus, clock, adapters, engines } = s;
  const tracker = makeJobTracker({ jobs, bus, clock });
  const runJob = makeRunJob({
    jobs,
    tracker,
    adapters,
    engines,
    projects: s.projects,
    threads: s.threads,
    saveFrame: makeSaveFrame({ frames: s.frames, files: s.files, ids: s.ids, clock }),
    bus,
    clock,
    onUnexpected: () => undefined,
  });
  return makeScheduler({
    ...makeFakeLaneDeps(),
    run: runJob,
    tracker,
    jobs,
    engines,
    engineFor: (model) => {
      const adapter = adapters.get(model);
      return adapter && engines.get(adapter.manifest.engine);
    },
    gpu: makeFakeGpu(null),
    timers: makeManualTimers(),
    clock,
    bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: () => undefined,
  });
};

/** The folder the fake local runs write their scratch files to. */
const SCRATCH_DIR = 'E:\\scratch';

/**
 * The local procedures' run over the fakes: the source's picture is a fake one of its size, the step's result is
 * the same picture with another salt. `start` is what the submit calls; `settled` waits for every run begun.
 */
const localRuns = (s: Stores, options: PostProcessOptions) => {
  const running: Promise<void>[] = [];
  const run = makeRunLocalPost({
    jobs: s.jobs,
    tracker: makeJobTracker({ jobs: s.jobs, bus: s.bus, clock: s.clock }),
    frames: s.frames,
    projects: s.projects,
    threads: s.threads,
    saveFrame: makeSaveFrame({ frames: s.frames, files: s.files, ids: s.ids, clock: s.clock }),
    bus: s.bus,
    clock: s.clock,
    frameBytes: {
      read: (source) =>
        Promise.resolve(fakeImageBytes({ width: source.width, height: source.height })),
    },
    steps: {
      version: 'fake-steps 1',
      ground: async (bytes) => (await s.files.inspectBytes(bytes)).ground,
      whiten:
        options.whiten ??
        (async (bytes) => {
          const { width, height } = await s.files.inspectBytes(bytes);
          return fakeImageBytes({ width, height, salt: 'whiten' });
        }),
    },
    files: s.files,
    scratchDir: SCRATCH_DIR,
    leavesNoTrace: () => false,
    onUnexpected: options.onUnexpected ?? (() => undefined),
  });
  return {
    start: (id: JobId): void => {
      running.push(run.start(id));
    },
    cancel: run.cancel,
    stop: run.stop,
    settled: async (): Promise<void> => {
      await Promise.all(running);
    },
  };
};

/** The submit use cases (a generation for a source, the post-process under test) feeding the scheduler. */
const submits = (
  s: Stores,
  queues: { enqueue: (id: JobId) => void; runLocal: (id: JobId) => void },
  options: PostProcessOptions,
) => {
  const { memory, missingFiles } = options;
  const { enqueue, runLocal } = queues;
  const { projects, threads, turns, jobs, frames, adapters, engines, ids, clock, bus } = s;
  return {
    submitGeneration: makeSubmitGeneration({
      projects,
      threads,
      turns,
      jobs,
      frames,
      adapters,
      engines,
      resolveImages: makeResolveImages({ frames, assets: s.assets }),
      resolveLoras: makeLoraCatalog({
        files: makeMemoryLoraFiles(),
        hashes: makeMemoryLoraHashCache(),
        triggers: makeMemoryLoraTriggers(),
        folders: () => [],
      }).resolve,
      seeds: makeScriptedSeeds(100),
      ids,
      clock,
      bus,
      enqueue,
    }),
    submit: makeSubmitPostProcess({
      threads,
      turns,
      jobs,
      frames,
      adapters,
      engines,
      ids,
      clock,
      bus,
      enqueue,
      runLocal,
      setMain: makeSetMain({ frames, bus }),
      ...(missingFiles === undefined ? {} : { missingFiles }),
      ...(options.chooseHelper === undefined ? {} : { chooseHelper: options.chooseHelper }),
      ...(options.degrid === undefined ? {} : { degrid: options.degrid }),
      ...(options.groundOf === undefined ? {} : { groundOf: options.groundOf }),
      ...(memory === undefined
        ? {}
        : {
            partsOf: () => memory.parts,
            held: () => new Set<MemoryPartKey>(),
            loading: () => new Set<MemoryPartKey>(),
            autoLoad: () => ({ diffusion: false, aux: false, llm: false, ...memory.auto }),
          }),
    }),
  };
};

/** A post-processing world over in-memory fakes: a fake model, its engine, the queue and a generated source on demand. */
export const setup = (options: PostProcessOptions = {}) => {
  const s = stores(options);
  const scheduler = queue(s);
  const local = localRuns(s, options);
  const { submit, submitGeneration } = submits(
    s,
    { enqueue: scheduler.enqueue, runLocal: local.start },
    options,
  );
  const settle = async (): Promise<void> => {
    while (scheduler.status().running !== null || scheduler.status().queued > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await local.settled();
  };
  /** A 512 px source frame made by a real generation through the fakes (of the remote model with `model`). */
  const source = async (model = 'fake-model'): Promise<GeneratedFrame> => {
    await submitGeneration({
      projectId: PROJECT.id,
      threadId: THREAD.id,
      model,
      mode: 't2i',
      prompt: 'a yellow coin',
      seeds: [5],
    });
    await settle();
    const [frame] = s.frames.rows;
    if (frame?.origin !== 'generated') {
      throw new Error('no generated source frame');
    }
    return frame;
  };
  const { engine, remoteEngine, jobs, turns, frames, files, bus, suspendEngine } = s;
  const cancelLocal = local.cancel;
  const stopLocal = local.stop;
  return {
    submit,
    settle,
    source,
    engine,
    remoteEngine,
    jobs,
    turns,
    frames,
    files,
    bus,
    suspendEngine,
    scheduler,
    cancelLocal,
    stopLocal,
  };
};
