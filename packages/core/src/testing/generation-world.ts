import { MAIN_WORKSPACE_ID, quotesEachCall } from '@onart/contracts';
import { createHash } from 'node:crypto';

import { makeEngineRegistry } from '../engines/index.ts';
import { makeResolveImages, makeSaveFrame, makeSetMain } from '../frames/index.ts';
import {
  makeAdapterRegistry,
  makeEngineOfJob,
  makeMoreFrames,
  makeRunJob,
  makeSubmitGeneration,
} from '../generation/index.ts';
import { makeLoraCatalog } from '../loras/index.ts';
import {
  DEFAULT_QUEUE_SETTINGS,
  makeJobTracker,
  makeScheduler,
  makeSkipJob,
} from '../queue/index.ts';
import { makeFakeLaneDeps } from '../queue/testing/index.ts';
import {
  makeFakeAdapter,
  makeFakeRemoteAdapter,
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
} from './index.ts';

import type { EnginePart } from '../memory/index.ts';
import type { FakeEngine } from './index.ts';
import type { EngineProgress, EngineRegistry } from '../engines/index.ts';
import type { AdapterRegistry, ReadMaskChannel } from '../generation/index.ts';
import type { RunSpend } from '../spend/index.ts';
import type { FollowRefs } from '../frames/index.ts';
import type { FolderGone } from '../projects/index.ts';
import type {
  GenerationRequest,
  JobId,
  MemoryPartKey,
  ProviderPrice,
  Project,
  Room,
  SkipResult,
  SpendEntry,
  Thread,
} from '@onart/contracts';

/** The project of the generation tests. */
export const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};

/** The thread of the generation tests. */
const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'red-scarf',
  createdAt: '2026-10-16T11:00:00.000Z',
};

/** A two-seed text-to-image request for the fake model. */
export const REQUEST: GenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
  seeds: [5, 6],
};

/** What a generation world can script: the engine's failures, a hold, a size drift, the seeds and the model memory. */
export interface GenerationOptions {
  fail?: () => Error | undefined;
  hold?: () => Promise<void> | undefined;
  /** Holds the engine's start (`ensureRunning`) until the promise settles. */
  start?: () => Promise<void> | undefined;
  /** How the engine answers `skip` (throw to refuse); absent = the engine cannot stop a sampler. */
  skip?: (jobId: JobId) => SkipResult;
  /** Added to the width the engine really writes (a size mismatch). */
  drift?: number;
  seeds?: number[];
  /** The parts the model's jobs load, and the keys that start absent from memory. */
  parts?: EnginePart[];
  absent?: MemoryPartKey[];
  /** The files the engine's own loaders of a job read inside it; absent = none. */
  ownFiles?: string[] | (() => string[]);
  /** The «Автоматично» switches the submit reads; absent = every type is manual. */
  auto?: { diffusion?: boolean; aux?: boolean; llm?: boolean };
  /** The step that brings a picture of another project into the request's; absent = refs are taken as they are. */
  followRefs?: FollowRefs;
  /** Whether the project's folder is gone, asked at each submit; absent = no folder is checked. */
  folderGone?: FolderGone;
  /** The reader of a mask's painted channels, for a request with areas; absent = the studio has none. */
  readMaskChannel?: ReadMaskChannel;
  /**
   * A remote model beside the local one (`fake-remote`, engine kind `fake-remote`, no parts): the levers of its engine, and
   * `keyMissing` for a provider with no key stored (the entry is suspended `provider-key-missing`).
   */
  remote?: {
    fail?: () => Error | undefined;
    hold?: () => Promise<void> | undefined;
    used?: { seed?: number; requestId?: string; cost?: number };
    progress?: EngineProgress[];
    keyMissing?: boolean;
  };
  /**
   * A second remote model, `fake-quoted`, on a provider that quotes each call (no list price): the levers of its engine, which
   * reports its quote in `progress` as a real one does.
   */
  quoted?: {
    hold?: () => Promise<void> | undefined;
    progress?: EngineProgress[];
  };
  /**
   * The money side of the remote model: the monthly `limit`, what is already `spent` this month, and the provider's `price` (absent =
   * unknown). Absent: nothing is priced or limited.
   */
  spend?: { limit?: number; spent?: number; price?: ProviderPrice };
  /** The projects that are the anonymous session's, as far as a submit asks. */
  sessionProjects?: string[];
  /** The user's switch that lets an agent spend; absent = off. */
  agentsMaySpend?: boolean;
}

/** The rows and clocks every builder of the world shares. */
interface World {
  readonly clock: ReturnType<typeof makeFixedClock>;
  readonly ids: ReturnType<typeof makeSequentialIds>;
  readonly bus: ReturnType<typeof makeMemoryEventBus>;
  readonly projects: ReturnType<typeof makeMemoryProjects>;
  readonly threads: ReturnType<typeof makeMemoryThreads>;
  readonly turns: ReturnType<typeof makeMemoryTurns>;
  readonly jobs: ReturnType<typeof makeMemoryJobs>;
  readonly frames: ReturnType<typeof makeMemoryFrames>;
  readonly assets: ReturnType<typeof makeMemoryAssets>;
  readonly files: ReturnType<typeof makeMemoryFrameFiles>;
}

/** The engine of the world: its output is a PNG of the requested size, plus `drift`; one engine, on no GPU. */
const buildEngines = (
  options: GenerationOptions,
  files: World['files'],
): { engine: FakeEngine; remoteEngine: FakeEngine; engines: EngineRegistry } => {
  const { quoted } = options;
  const engine = makeFakeEngine('fake', {
    writeOutput: (path, job) => {
      const payload = job.payload as { width: number; height: number };
      files.addImage(path, {
        sha256: createHash('sha256').update(path).digest('hex'),
        format: 'png',
        width: payload.width + (options.drift ?? 0),
        height: payload.height,
      });
    },
    ...(options.fail === undefined ? {} : { fail: options.fail }),
    ...(options.hold === undefined ? {} : { hold: options.hold }),
    ...(options.start === undefined ? {} : { start: options.start }),
    ...(options.skip === undefined ? {} : { skip: options.skip }),
  });
  const remote = options.remote;
  const remoteEngine = makeFakeEngine('fake-remote', {
    writeOutput: (path) => {
      files.addImage(path, {
        sha256: createHash('sha256').update(path).digest('hex'),
        format: 'png',
        width: 512,
        height: 512,
      });
    },
    ...remote, // the levers of the fake engine (`keyMissing` is read below, by the entry)
  });
  const quotedEngine = makeFakeEngine('fake-quoted', {
    writeOutput: (path) => {
      files.addImage(path, {
        sha256: createHash('sha256').update(path).digest('hex'),
        format: 'png',
        width: 512,
        height: 512,
      });
    },
    ...quoted,
  });
  const engines = makeEngineRegistry([
    { engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false },
    ...(quoted === undefined
      ? []
      : [{ engine: quotedEngine, version: 'fake quoted 1', lock: 'higgsfield.1', usesGpu: false }]),
    ...(remote === undefined
      ? []
      : [
          {
            engine: remoteEngine,
            version: 'fake remote 1',
            lock: 'fal.queue.1',
            usesGpu: false,
            ...(remote.keyMissing === true
              ? {
                  suspended: 'The provider has no key',
                  suspendedReason: 'provider-key-missing' as const,
                }
              : {}),
          },
        ]),
  ]);
  return { engine, remoteEngine, engines };
};

/** What the world's scheduler is wired to: the job runner, the engines, the adapters that name each model's engine, and where an unexpected error goes. */
interface ExecutorHooks {
  run: ReturnType<typeof makeRunJob>;
  engines: EngineRegistry;
  adapters: AdapterRegistry;
  unexpected: unknown[];
}

/** The scheduler of the world, over the fake model memory; its jobs are run by `run`. */
const buildExecutor = (world: World, options: GenerationOptions, hooks: ExecutorHooks) => {
  const { run, engines, adapters, unexpected } = hooks;
  const lane = makeFakeLaneDeps({ absent: options.absent ?? [] });
  const executor = makeScheduler({
    ...lane,
    partsOf: (id) =>
      partsKnownTo(lane.memory, partsOfModel(adapters, options, world.jobs.findById(id)?.model)),
    run,
    tracker: makeJobTracker({ jobs: world.jobs, bus: world.bus, clock: world.clock }),
    jobs: world.jobs,
    engines,
    engineFor: (model) => {
      const adapter = adapters.get(model);
      return adapter && engines.get(adapter.manifest.engine);
    },
    isRemoteModel: (model) => adapters.get(model)?.manifest.remote !== undefined,
    gpu: makeFakeGpu(null),
    timers: makeManualTimers(),
    clock: world.clock,
    bus: world.bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: (error) => unexpected.push(error),
  });
  return { executor, lane };
};

/** What the world's submit reads: the registries, and the scheduler and memory it hands jobs to. */
interface SubmitHooks {
  adapters: AdapterRegistry;
  engines: EngineRegistry;
  executor: ReturnType<typeof makeScheduler>;
  lane: ReturnType<typeof makeFakeLaneDeps>;
  spend: RunSpend | undefined;
}

/** The world's spending ports over a ledger in memory: what is spent is the start sum and every entry written, as the server counts. */
const makeSpend = (
  options: GenerationOptions,
): { ports: RunSpend | undefined; entries: Omit<SpendEntry, 'id'>[] } => {
  const entries: Omit<SpendEntry, 'id'>[] = [];
  const { spend } = options;
  if (spend === undefined) {
    return { ports: undefined, entries };
  }
  return {
    entries,
    ports: {
      limit: () => spend.limit,
      spent: () => entries.reduce((sum, entry) => sum + entry.amount, spend.spent ?? 0),
      price: (provider) => Promise.resolve(quotesEachCall(provider) ? undefined : spend.price), // a provider that quotes each call has no list price
      record: (entry) => entries.push(entry),
    },
  };
};

/** The parts of a model's job: `options.parts` for a local model, none for a remote one (it loads nothing). */
const partsOfModel = (
  adapters: AdapterRegistry,
  options: GenerationOptions,
  model: string | undefined,
): EnginePart[] =>
  model !== undefined && adapters.get(model)?.manifest.remote !== undefined
    ? []
    : (options.parts ?? []);

/** `generate.submit` and `generate.more` of the world, over its stores and its fake model memory. */
const buildSubmits = (world: World, options: GenerationOptions, hooks: SubmitHooks) => {
  const { adapters, engines, executor, lane, spend } = hooks;
  const deps: Parameters<typeof makeSubmitGeneration>[0] = {
    projects: world.projects,
    threads: world.threads,
    turns: world.turns,
    jobs: world.jobs,
    frames: world.frames,
    adapters,
    engines,
    resolveImages: makeResolveImages({ frames: world.frames, assets: world.assets }),
    followRefs: options.followRefs,
    folderGone: options.folderGone,
    readMaskChannel: options.readMaskChannel,
    setMain: makeSetMain({ frames: world.frames, bus: world.bus }),
    resolveLoras: makeLoraCatalog({
      files: makeMemoryLoraFiles(),
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      folders: () => [],
    }).resolve,
    seeds: makeScriptedSeeds(...(options.seeds ?? [100])),
    ids: world.ids,
    clock: world.clock,
    bus: world.bus,
    enqueue: executor.enqueue,
    partsOf: (job) => partsKnownTo(lane.memory, partsOfModel(adapters, options, job.model)),
    ownFilesOf: () =>
      typeof options.ownFiles === 'function' ? options.ownFiles() : (options.ownFiles ?? []),
    held: () => lane.memory.held(),
    loading: () => lane.memory.loading(),
    offerFor: offerVram,
    autoLoad: () => ({ diffusion: false, aux: false, llm: false, ...options.auto }),
    isSessionProject: (projectId) => options.sessionProjects?.includes(projectId) === true,
    agentsMaySpend: () => options.agentsMaySpend === true,
    spend,
  };
  return { submit: makeSubmitGeneration(deps), more: makeMoreFrames(deps) };
};

/** The room a waiting submit is offered in this world: VRAM fits (the offer is the submit's, not the room's). */
const offerVram = (): { readonly offer: 'vram'; readonly room: Room } => ({
  offer: 'vram',
  room: { needMb: 0, freeMb: 0, holders: [], canOffload: false },
});

/** Waits until the lane is idle: nothing running and nothing queued. */
const settleLane = async (executor: {
  status: () => { running: unknown; queued: number };
}): Promise<void> => {
  while (executor.status().running !== null || executor.status().queued > 0) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/**
 * The parts a model's jobs load, as the fake memory learns them: a part is held only once memory knows it (the scheduler
 * fixture does the same, `memoryOf`), so every reader of the parts registers them here.
 */
const partsKnownTo = (
  memory: { know: (keys: MemoryPartKey[]) => void },
  parts: EnginePart[],
): EnginePart[] => {
  memory.know(parts.map((part) => part.key));
  return parts;
};

/**
 * A generation world over fakes: the use cases of submit and run, a scheduler on the fake model memory, and the rows the
 * tests read. `settle` waits until the lane is idle.
 */
export const setupGeneration = (options: GenerationOptions = {}) => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const world: World = {
    clock,
    ids: makeSequentialIds(),
    bus: makeMemoryEventBus(clock),
    projects: makeMemoryProjects(),
    threads: makeMemoryThreads(),
    turns: makeMemoryTurns(),
    jobs: makeMemoryJobs(),
    frames: makeMemoryFrames(),
    assets: makeMemoryAssets(),
    files: makeMemoryFrameFiles(),
  };
  world.projects.insert(PROJECT);
  world.threads.insert(THREAD);
  const { engine, remoteEngine, engines } = buildEngines(options, world.files);
  const adapters = makeAdapterRegistry([
    makeFakeAdapter(),
    ...(options.remote === undefined ? [] : [makeFakeRemoteAdapter()]),
    ...(options.quoted === undefined ? [] : [makeFakeRemoteAdapter('fake-quoted', 'higgsfield')]),
  ]);
  const unexpected: unknown[] = [];
  const spend = makeSpend(options);
  const runJob = makeRunJob({
    spend: spend.ports,
    jobs: world.jobs,
    tracker: makeJobTracker({ jobs: world.jobs, bus: world.bus, clock }),
    adapters,
    engines,
    projects: world.projects,
    threads: world.threads,
    saveFrame: makeSaveFrame({ frames: world.frames, files: world.files, ids: world.ids, clock }),
    bus: world.bus,
    clock,
    onUnexpected: (_id, error) => unexpected.push(error),
  });
  const hooks = { run: runJob, engines, adapters, unexpected };
  const { executor, lane } = buildExecutor(world, options, hooks);
  const { submit, more } = buildSubmits(world, options, {
    adapters,
    engines,
    executor,
    lane,
    spend: spend.ports,
  });
  return {
    submit,
    more,
    spendEntries: spend.entries,
    skip: makeSkipJob({
      jobs: world.jobs,
      engineOf: makeEngineOfJob({ jobs: world.jobs, adapters, engines }),
    }),
    settle: () => settleLane(executor),
    /** The job runner itself: a test that runs several jobs at once, as the paid calls of different providers may, calls it by hand. */
    run: runJob,
    executor,
    engine,
    remoteEngine,
    jobs: world.jobs,
    turns: world.turns,
    frames: world.frames,
    assets: world.assets,
    files: world.files,
    bus: world.bus,
    unexpected,
    projects: world.projects,
    memory: lane.memory,
  };
};
