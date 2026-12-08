import { makeMemoryEventBus } from '../events/testing/index.ts';
import { makeFakeEngine } from '../engines/testing/index.ts';
import {
  DEFAULT_QUEUE_SETTINGS,
  isPauseAbort,
  makeJobTracker,
  makeScheduler,
} from '../queue/index.ts';
import { makeFakePartMemory, makeMemoryJobs } from '../queue/testing/index.ts';
import { makeFakeGpu, makeFixedClock, makeManualTimers } from '../system/testing/index.ts';

import type { EngineEntry } from '../engines/index.ts';
import type { FakeEngine } from '../engines/testing/index.ts';
import type { EnginePart } from '../memory/index.ts';
import type { JobTracker, JobOutcome, RunJob } from '../queue/index.ts';
import type {
  ErrorPayload,
  GpuStatus,
  Job,
  JobId,
  MemoryPartKey,
  ModelId,
  ResolvedJob,
} from '@onart/contracts';

/** Test fixture of the scheduler specs: a GPU reading with `freeMb` free. */
export const gpu = (freeMb: number): GpuStatus => ({
  name: 'GPU',
  totalMb: 12288,
  freeMb,
  foreign: [],
});
/** The id of the n-th test job. */
export const id = (n: number): JobId => `job_000000000${String(n)}`;
/** An `ENGINE_FAILED` payload of the given `details.kind`. */
export const failure = (kind: string): ErrorPayload => ({
  code: 'ENGINE_FAILED',
  message: `${kind} failure`,
  details: { kind },
});

/** What a scripted run does on its `attempt`-th try (1-based) of a job. */
type Act = 'done' | 'hold' | 'hold-done' | 'throw' | ErrorPayload;

/** What `setup` can script. */
export interface Options {
  gpu?: GpuStatus | null;
  /** Models served by the CPU-side fake engine; every other model runs on the GPU one. */
  cpuModels?: string[];
  act?: (job: JobId, attempt: number) => Act;
  /** The parts a model's jobs load; none by default. */
  parts?: (model: ModelId) => EnginePart[];
  /** The parts that start absent from memory; every other known part is held (the default). */
  absent?: MemoryPartKey[];
  /** What a load refuses (`NO_ROOM`), by place; `fixed`: as a place the user fixed that does not fit (its room says `fixed`). */
  refuse?: { vram?: boolean; ram?: boolean; fixed?: boolean };
  /** Every load fails (`ENGINE_FAILED` oom) and memory changes, as a failed part does. */
  fail?: boolean;
  /** Parts the memory does not table: a load naming one is refused `NOT_FOUND` (`unknown-part`). */
  unknown?: MemoryPartKey[];
  /** The «Автоматично» switches. */
  auto?: { diffusion?: boolean; aux?: boolean; llm?: boolean };
  /** VRAM an LLM holds, which the room names as its holder. */
  llmMb?: number;
  /** That LLM is placed `auto`: the gate and an OOM recovery may park it. */
  llmParkable?: boolean;
  /** The GPU's total memory the room reads (default 12 288 MB). */
  gpuTotalMb?: number;
  /** The OOM recovery's offload is refused `in-use`: the helper is parked and the job retried all the same. */
  offloadRefused?: boolean;
  /** The size and the VRAM now of each part a job uses (default: weightless parts). */
  partMb?: { sizeMb: number; vramMb: number; placement?: 'vram' | 'ram' | 'auto' };
  /** The figures of a part by its key, over `partMb`. */
  partsMb?: Record<MemoryPartKey, { sizeMb: number; vramMb: number }>;
  /** The engine's own VRAM (its context and our parts in it); the rest of the used VRAM is other programs'. */
  engineMb?: number;
}

/** One engine part of a model: a diffusion model's file, held under `<model>:0000000000000001` until a test takes it out. */
export const partOf = (model: string): EnginePart => ({
  key: `${model}:0000000000000001`,
  role: 'diffusion',
  class: 'UNETLoader',
  file: `${model}.safetensors`,
});

/** Lets pending promise work and zero-delay timers settle. */
export const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** A `RunJob` that follows `act`, records the jobs it started and parks a `hold` until released. */
export const scriptedRun = (
  tracker: JobTracker,
  started: JobId[],
  script: Options['act'],
): { run: RunJob; holds: Map<JobId, () => void> } => {
  const attempts = new Map<JobId, number>();
  const holds = new Map<JobId, () => void>();
  const run: RunJob = async (jobId, signal): Promise<JobOutcome> => {
    started.push(jobId);
    tracker.move(jobId, 'starting');
    tracker.move(jobId, 'running');
    const attempt = (attempts.get(jobId) ?? 0) + 1;
    attempts.set(jobId, attempt);
    const act = script?.(jobId, attempt) ?? 'done';
    if (act === 'throw') {
      throw new TypeError('a bug in run');
    }
    if (act === 'hold' || act === 'hold-done') {
      await new Promise<void>((resolve) => {
        holds.set(jobId, resolve);
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    }
    if (signal.aborted && act !== 'hold-done') {
      if (isPauseAbort(signal)) {
        return { kind: 'paused' }; // as `makeRunJob`: the row stays, the scheduler puts the job back
      }
      tracker.move(jobId, 'cancelled');
      return { kind: 'finished' };
    }
    if (typeof act === 'object') {
      return { kind: 'failed', error: act };
    }
    tracker.move(jobId, 'done');
    return { kind: 'finished' };
  };
  return { run, holds };
};

/**
 * The fake model memory of a scenario and the parts its jobs load: each model's parts are known to memory when a job
 * asks for them, and the GPU reading is the probe's own.
 */
const memoryOf = (
  options: Options,
  probe: { reading: GpuStatus | null },
  jobs: { findById(id: JobId): Job | undefined },
) => {
  const memory = makeFakePartMemory({
    absent: options.absent ?? [],
    refuse: options.refuse ?? {},
    fail: options.fail,
    unknown: options.unknown,
    llmMb: options.llmMb,
    llmParkable: options.llmParkable,
    gpuTotalMb: options.gpuTotalMb,
    partMb: options.partMb,
    partsMb: options.partsMb,
    engineMb: options.engineMb,
    offloadRefused: options.offloadRefused,
    gpuFreeMb: () => probe.reading?.freeMb ?? null,
  });
  const partsOf = (id: JobId): EnginePart[] => {
    const job = jobs.findById(id);
    const parts = job === undefined ? [] : (options.parts?.(job.model) ?? []);
    memory.know(parts.map((part) => part.key));
    return parts;
  };
  return { memory, partsOf };
};

/**
 * A scheduler over fakes (memory jobs, manual timers, a fake GPU probe, a fake memory, a GPU and a CPU fake engine) with
 * `add(n)` to insert and enqueue a job and `release(id)` to end a held run.
 */
export const setup = (options: Options = {}) => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const jobs = makeMemoryJobs();
  const bus = makeMemoryEventBus(clock);
  const tracker = makeJobTracker({ jobs, bus, clock });
  const timers = makeManualTimers();
  const probe = makeFakeGpu(options.gpu === undefined ? gpu(8000) : options.gpu);
  const gpuEngine: FakeEngine = makeFakeEngine('gpu', { writeOutput: () => undefined });
  const cpuEngine: FakeEngine = makeFakeEngine('cpu', { writeOutput: () => undefined });
  const entries: Record<string, EngineEntry> = {
    gpu: { engine: gpuEngine, version: 'v', lock: 'l', usesGpu: true },
    cpu: { engine: cpuEngine, version: 'v', lock: 'l', usesGpu: false },
  };
  const started: JobId[] = [];
  const errors: unknown[] = [];
  const { run, holds } = scriptedRun(tracker, started, options.act);
  const { memory, partsOf } = memoryOf(options, probe, jobs);
  const scheduler = makeScheduler({
    jobs,
    tracker,
    run,
    engines: { all: () => Object.values(entries) },
    engineFor: (model) => entries[(options.cpuModels ?? []).includes(model) ? 'cpu' : 'gpu'],
    partsOf,
    memory,
    config: {
      autoLoad: () => ({ diffusion: false, aux: false, llm: false, ...options.auto }),
    },
    gpu: probe,
    timers,
    clock,
    bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: (error) => errors.push(error),
  });
  const add = (n: number, over: Partial<Job> = {}): JobId => {
    const job: Job = {
      id: id(n),
      turnId: 'trn_aaaaaaaaaa',
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      model: 'a',
      mode: 't2i',
      seed: n,
      state: 'queued',
      priority: 10,
      attempts: 0,
      createdAt: '2026-10-16T12:00:00.000Z',
      ...over,
    };
    jobs.insert({ job, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
    scheduler.enqueue(job.id);
    return job.id;
  };
  const state = (n: number): string | undefined => jobs.findById(id(n))?.state;
  return {
    scheduler,
    add,
    state,
    jobs,
    bus,
    /** The scheduler's clock: a test moves it to place a pause after a call that was asked before it. */
    clock,
    timers,
    probe,
    gpuEngine,
    cpuEngine,
    started,
    errors,
    /** The model memory the lane reads and acts on: its acts, and what is absent. */
    memory,
    release: (jobId: JobId) => holds.get(jobId)?.(),
  };
};
