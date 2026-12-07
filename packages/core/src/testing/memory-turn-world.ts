import { AppError } from '@onart/contracts';

import { makeFakeEngine } from '../engines/testing/index.ts';
import { makeMemoryEventBus } from '../events/testing/index.ts';
import { makeMemoryService } from '../memory/index.ts';
import {
  EMPTY_GPU,
  makeFakeLlm,
  makeFakeMemoryConfig,
  makeFakeMemoryEngine,
  makeFakeProcessMemory,
  ROOMY_RAM,
} from '../memory/testing/index.ts';
import { DEFAULT_QUEUE_SETTINGS, makeJobTracker, makeScheduler } from '../queue/index.ts';
import { makeMemoryJobs } from '../queue/testing/index.ts';
import {
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeManualTimers,
} from '../system/testing/index.ts';
import { id, partOf, scriptedRun } from './scheduler-fixture.ts';

import type { EngineEntry } from '../engines/index.ts';
import type { ChosenPart, MemoryService } from '../memory/index.ts';
import type { FakeMemoryEngine } from '../memory/testing/index.ts';
import type { PartMemory, Scheduler } from '../queue/index.ts';
import type {
  Job,
  JobId,
  MemoryCause,
  MemoryPartKey,
  ModelMemory,
  ResolvedJob,
} from '@onart/contracts';

/** What the world varies: how a job's run goes, the idle minutes, the models whose parts exist, the VRAM free. */
export interface TurnWorldOptions {
  readonly act?: (job: JobId) => 'done' | 'hold';
  readonly idle?: Parameters<typeof makeFakeMemoryConfig>[0];
  /** The models whose parts the engine can hold (each `PART_MB` big). Absent: `a` and `b`. */
  readonly models?: readonly string[];
  readonly freeMb?: number;
}

/** The size of every part of the world, in MiB. */
const PART_MB = 2000;

const NOW = '2026-10-16T12:00:00.000Z';

/** The part of the world's model `name` as the memory table chooses it. */
const chosenOf = (name: string): ChosenPart => ({
  spec: partOf(name),
  name,
  models: [],
  device: 'gpu',
  sizeMb: PART_MB,
  sizeFrom: 'file',
  auto: false,
});

/**
 * The queue's `PartMemory` over a memory service, as `apps/server`'s bridge makes it: held and loading from the status the last
 * `memory.changed` carried. The service is read late, because the scheduler's demand is the service's own.
 */
const partMemoryOver = (
  bus: ReturnType<typeof makeMemoryEventBus>,
  service: () => MemoryService,
): PartMemory => {
  let latest: ModelMemory | undefined;
  bus.subscribe((event) => {
    if (event.type === 'memory.changed') {
      latest = event.data.status;
    }
  });
  const keysWhere = (states: readonly string[]): Set<MemoryPartKey> =>
    new Set(
      (latest?.parts ?? []).filter((part) => states.includes(part.state)).map((part) => part.key),
    );
  return {
    held: () => keysWhere(['loaded', 'offloading']),
    loading: () => keysWhere(['waiting', 'loading']),
    knows: (key) => service().knows(key),
    onChange: (listener) =>
      bus.subscribe((event) => {
        if (event.type === 'memory.changed') {
          listener(event.data.change?.cause);
        }
      }),
    room: (inUse) => service().room(inUse),
    load: async (keys, to, cause) => {
      await service().load({ keys, cause, ...(to === undefined ? {} : { to }) });
    },
    switchTo: async (parts, by) => {
      const keys = service().releaseOldSetup({ keys: parts.map((part) => part.key), by });
      const out = (): boolean => {
        const still = keysWhere(['loaded', 'unloading']);
        return keys.every((key) => !still.has(key));
      };
      await new Promise<void>((resolve) => {
        const stop = bus.subscribe((event) => {
          if (event.type === 'memory.changed' && out()) {
            stop();
            resolve();
          }
        });
        if (out()) {
          stop();
          resolve();
        }
      });
    },
    parkLlm: (cause) => service().parkLlm(cause),
    takeLoadsOff: () => {
      service().takeLoadsOff();
    },
    giveLoadsBack: () => {
      service().giveLoadsBack();
    },
    offloadAll: async (cause) => {
      await service().unload({ keys: [...keysWhere(['loaded'])], to: 'ram', cause });
    },
    engineStopped: (by) => {
      service().engineStopped(by);
    },
  };
};

/** Where the engine's calls and the jobs' starts are noted: `log` is their order, `violations` the calls beside a job. */
interface Journal {
  readonly log: string[];
  readonly violations: string[];
}

/**
 * The memory's engine port with ComfyUI's `exclusive`: a call made while a job runs is noted as a violation and answers
 * `CONFLICT`; any other is noted in the log and goes to the fake engine.
 */
const exclusiveEngine = (
  inner: FakeMemoryEngine,
  jobRuns: () => boolean,
  journal: Journal,
): FakeMemoryEngine => {
  const guard = (name: string, keys: readonly string[], call: () => Promise<void>) => {
    const label = `${name} ${keys.join(',')}`;
    if (jobRuns()) {
      journal.violations.push(`${label} beside a running job`);
      return Promise.reject(new AppError('CONFLICT', 'the engine is busy with a prompt'));
    }
    journal.log.push(label);
    return call();
  };
  return {
    ...inner,
    hold: (parts, place, signal) =>
      guard(
        'hold',
        parts.map((part) => part.key),
        () => inner.hold(parts, place, signal),
      ),
    offload: (keys) => guard('offload', keys, () => inner.offload(keys)),
    release: (keys) => guard('release', keys, () => inner.release(keys)),
  };
};

/** Inserts a queued job of `model` and hands it to the scheduler. */
const addJob = (
  jobs: ReturnType<typeof makeMemoryJobs>,
  scheduler: Scheduler,
  n: number,
  model: string,
): JobId => {
  const job: Job = {
    id: id(n),
    turnId: 'trn_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    model,
    mode: 't2i',
    seed: n,
    state: 'queued',
    priority: 10,
    attempts: 0,
    createdAt: NOW,
  };
  jobs.insert({ job, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
  scheduler.enqueue(job.id);
  return job.id;
};

/** The fakes at the queue's edges and the scheduler over them: the memory it reads is the service, read late. */
const makeQueueSide = (
  options: TurnWorldOptions,
  service: () => MemoryService,
  journal: Journal,
) => {
  const clock = makeFixedClock(NOW);
  const timers = makeManualTimers();
  const bus = makeMemoryEventBus(clock);
  const jobs = makeMemoryJobs();
  const tracker = makeJobTracker({ jobs, bus, clock });
  const gpu = makeFakeGpu({ ...EMPTY_GPU, freeMb: options.freeMb ?? 23900 });
  const gpuEngine = makeFakeEngine('gpu', { writeOutput: () => undefined });
  const entry: EngineEntry = { engine: gpuEngine, version: 'v', lock: 'l', usesGpu: true };
  const started: JobId[] = [];
  const partsOfJob = (job: JobId) => {
    const row = jobs.findById(job);
    return row === undefined ? [] : [partOf(row.model)];
  };
  const { run: scripted, holds } = scriptedRun(
    tracker,
    started,
    (job) => options.act?.(job) ?? 'done',
  );
  const scheduler = makeScheduler({
    jobs,
    tracker,
    run: async (job, signal) => {
      journal.log.push(`job ${job} starts`);
      await gpuEngine.ensureRunning(); // a job starts its engine, so a stop finds it up
      const keys = partsOfJob(job).map((part) => part.key);
      for (const key of keys) {
        service().setUse(key, { kind: 'job', jobId: job, loras: 0 });
      }
      try {
        return await scripted(job, signal);
      } finally {
        for (const key of keys) {
          service().setUse(key, null);
        }
      }
    },
    engines: { all: () => [entry] },
    engineFor: () => entry,
    partsOf: partsOfJob,
    memory: partMemoryOver(bus, service),
    config: { autoLoad: () => ({ diffusion: false, aux: false, llm: false }) },
    gpu,
    timers,
    clock,
    bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: (error) => {
      journal.violations.push(`scheduler error: ${String(error)}`);
    },
  });
  return { clock, timers, bus, jobs, gpu, gpuEngine, started, holds, scheduler };
};

/**
 * The real scheduler over the real memory service, with fakes at the edges and an engine that answers `CONFLICT` to a call
 * made while a job runs (ComfyUI's `exclusive`): a world to prove that no memory act meets a job. `violations` lists the engine
 * calls that came beside a job; `log` is the order of the engine's calls and the jobs' starts.
 */
export const makeTurnWorld = (options: TurnWorldOptions = {}) => {
  const journal: Journal = { log: [], violations: [] };
  const built: { service?: MemoryService } = {};
  const service = (): MemoryService => {
    if (built.service === undefined) {
      throw new AppError('INTERNAL', 'the world is not built yet');
    }
    return built.service;
  };
  const queue = makeQueueSide(options, service, journal);
  const { clock, timers, gpu, scheduler } = queue;
  const sizes = Object.fromEntries(
    (options.models ?? ['a', 'b']).map((model) => [partOf(model).key, PART_MB]),
  );
  const inner = makeFakeMemoryEngine(sizes);
  built.service = makeMemoryService({
    clock,
    timers,
    events: queue.bus,
    gpu,
    ram: makeFakeMemory(ROOMY_RAM),
    processes: makeFakeProcessMemory(),
    engine: exclusiveEngine(inner, () => scheduler.status().running !== null, journal),
    llm: makeFakeLlm(),
    config: makeFakeMemoryConfig(options.idle ?? { toRam: 10, out: 30 }),
    demand: scheduler.demand,
    turn: { held: scheduler.held, run: scheduler.act },
    stopEngine: async () => {
      await scheduler.stopEngines().catch(() => undefined);
    },
  });
  let elapsedMs = 0;
  return {
    scheduler,
    service: service(),
    gpu,
    engine: inner,
    gpuEngine: queue.gpuEngine,
    log: journal.log,
    violations: journal.violations,
    started: queue.started,
    cause: { kind: 'user', at: NOW } satisfies MemoryCause,
    /** Chooses the parts of these models: the memory table knows them from here. */
    choose: (...models: string[]): void => {
      service().choose(models.map(chosenOf));
    },
    /** Inserts and enqueues a job of `model`. */
    add: (n: number, model: string): JobId => addJob(queue.jobs, scheduler, n, model),
    state: (n: number): string | undefined => queue.jobs.findById(id(n))?.state,
    release: (job: JobId): void => queue.holds.get(job)?.(),
    /** Moves the clock and the timers together. */
    advance: (ms: number): void => {
      elapsedMs += ms;
      clock.set(new Date(Date.parse(NOW) + elapsedMs).toISOString());
      timers.advance(ms);
    },
    /** One part of the memory's status by its model's name. */
    partOfModel: async (model: string) =>
      (await service().status({ fresh: true })).parts.find(
        (part) => part.key === partOf(model).key,
      ),
  };
};
