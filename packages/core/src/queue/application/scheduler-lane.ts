import { AppError } from '@onart/contracts';

import { makePendingJobs } from './pending-jobs.ts';
import { makeSpell } from './queue-spell.ts';

import type { EngineEntry, EngineRegistry } from '../../engines/index.ts';
import type { EventBus } from '../../events/index.ts';
import type { EnginePart, MemoryConfig } from '../../memory/index.ts';
import type { Clock, GpuProbe, Timers } from '../../system/index.ts';
import type { QueueSettings } from '../domain/queue-settings.ts';
import type { Candidate } from '../domain/scheduling.ts';
import type { JobTracker } from './job-tracker.ts';
import type { PendingJobs } from './pending-jobs.ts';
import type { JobRepository, PartMemory, RunJob } from './ports.ts';
import type { SpellView } from './queue-spell.ts';
import type {
  ErrorPayload,
  GpuStatus,
  Job,
  JobId,
  JobState,
  JobWaitingFor,
  LlmTask,
  MemoryPartKey,
  ModelId,
  QueueStatus,
} from '@onart/contracts';

/** What `makeScheduler` needs. */
export interface SchedulerDeps {
  jobs: Pick<JobRepository, 'findById'>;
  tracker: JobTracker;
  /** Runs one job through its engine (generation's `makeRunJob`). */
  run: RunJob;
  /** The engine entry that serves `model`; undefined when the model or engine is unknown. */
  engineFor: (model: ModelId) => EngineEntry | undefined;
  /** Every engine of the studio: `system.stopEngine` reads each one's own state, so it reaches an engine whoever started it. */
  engines: Pick<EngineRegistry, 'all'>;
  /**
   * The parts a job's graph loads, read when the job is queued and again when it is picked to run: the keys the lane waits for and
   * the roles that size its working room. Empty for a job whose engine names none.
   */
  partsOf: (id: JobId) => readonly EnginePart[];
  /** The model memory the lane reads and acts on (`PartMemory`, wired by `apps/server` over `core/memory`). */
  memory: PartMemory;
  /** The «Автоматично завантажувати» switches, read at each sweep. */
  config: Pick<MemoryConfig, 'autoLoad'>;
  gpu: GpuProbe;
  timers: Timers;
  clock: Clock;
  bus: EventBus;
  settings: QueueSettings;
  /**
   * The activation allowance of a job for the gate's working room: its model's (the manifest's `catalog.memory.activationMb`), or a
   * procedure's helper's (the row's `activationMb`); undefined when none is declared, so the queue takes `WORK_MB`.
   */
  activationMbOf?: ((job: Job) => number | undefined) | undefined;
  /**
   * Whether a model runs on a provider's server (a paid call that holds no engine of ours). Such a job is never read as
   * «loaded» and never jumps the queue as one; a pause lets it finish instead of aborting a call that was paid for; and its
   * failure is never recovered (no repeat, and the local engine and the memory records are left alone). Absent: no model is remote.
   */
  isRemoteModel?: ((model: ModelId) => boolean) | undefined;
  /** Hears what must not throw out of the lane: an engine that would not stop, a bug. */
  onError: (error: unknown, jobId?: JobId) => void;
}

/** The job on the GPU lane and the signal that aborts it. */
export interface CurrentJob {
  readonly id: JobId;
  readonly controller: AbortController;
  /**
   * Why its signal was aborted: `cancel` and `stop` write `cancel` (it wins over a pause that came first), a pause writes
   * `pause` only when nothing ended it before. Undefined while nothing aborted it.
   */
  ending: 'pause' | 'cancel' | undefined;
}

/** A GPU lease (`withGpu`) on the lane: the task record the queue shows, and what the lane needs to end it. */
export interface LeaseEntry {
  /** What `queue.status` lists; `state` and `startedAt` change as the lease goes on. */
  record: LlmTask;
  /**
   * Aborts the running task (`cancelLease`, `stop`, a pause); its signal is joined with the caller's. A call a pause stopped
   * takes a fresh one for its next run.
   */
  controller: AbortController;
  /** Rejects the caller of a lease that is dropped while it waits. */
  readonly drop: (error: unknown) => void;
  /** A call or held start a pause stopped or reached: it waits on the list, not queued on the lane, until `resume` runs it again. */
  parked: boolean;
  /** A cancel or a stop aborted the running task: a pause's abort that came first no longer parks it. */
  cancelled: boolean;
  /** The helper's upkeep (`GpuLeaseOptions.outlivesPause`): a pause neither drops nor aborts it. */
  readonly outlivesPause: boolean;
  /**
   * A `load` lease a pause holds (it was on the list when the pause began, or was asked before it): its turn parks until `resume`,
   * as a call's does, while a start asked during the pause runs. Cleared by `resume`.
   */
  held: boolean;
  /** Tells the lease's owner it is held (`true`) or released (`false`): `GpuLeaseOptions.onHeld`. */
  readonly onHeld: ((held: boolean) => void) | undefined;
  /** Removes the caller's abort listener (the lease is over). */
  detach: () => void;
  /** Puts the lease's next turn on the lane's tail (its first turn, and each rerun after a pause). */
  rerun: () => void;
}

/** A job that waits for memory, or that the lane is about to queue: its candidate and what it needs. */
export interface Need {
  readonly candidate: Candidate;
  /**
   * The parts its graph loads: read when the job is queued and again when it is picked to run and when it fails for a part
   * (`partsFor`), since the graph reads the encoder's device (the CPU switch) at run, and a flip while the job was queued
   * changes its keys.
   */
  parts: readonly EnginePart[];
  /**
   * Whether «Автоматично» may load its parts by itself. False once a part left memory under it (a crash, a CUDA error, an
   * idle step, a `not-loaded`): then a new act is needed.
   */
  reloadOk: boolean;
  /**
   * The epoch of the memory when the job last began to wait (set again by each `park`): it is released only by a later
   * change. Mutable, so a job parked again after a change waits for the next one.
   */
  wakeEpoch: number;
  /** The working room the gate asks beyond the parts (`workMbOf`: the helper's or the model's allowance). */
  readonly workMb: number;
}

/** One lane item (a Load or Unload of memory) queued between two jobs; its caller awaits `done`. */
export interface LaneItem {
  /** The act; `signal` aborts it when the studio stops. */
  readonly run: (signal: AbortSignal) => Promise<void>;
  /** The job whose automatic load this is: `cancel` of that job drops the item before it runs. Undefined otherwise. */
  readonly owner: JobId | undefined;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

/** The mutable state of one scheduler; only `scheduler*.ts` touch it. */
export interface LaneState {
  /** No job starts: `pause`, or `hold` for a caller with a reason of its own. `queue.status` shows it. */
  paused: boolean;
  /**
   * The pause of `Scheduler.pause`, which put out the load: the running job was interrupted and no automatic load of a
   * waiting job starts until `resume`. False for a plain `hold`.
   */
  interrupted: boolean;
  /**
   * When `Scheduler.pause` began (ms on the studio's clock), while `interrupted`: a helper start asked at or before it, whose lease
   * is made after it, is held for the resume (`GpuLeaseOptions.askedAt`).
   */
  pausedAt: number | undefined;
  stopped: boolean;
  current: CurrentJob | undefined;
  /** The Load or Unload item that runs now, and the signal that aborts it (`stop`). */
  acting: { readonly controller: AbortController } | undefined;
  /** Load and Unload items waiting for their turn, in arrival order. */
  items: LaneItem[];
  /** Jobs waiting for memory (`waiting_model`), by id. */
  modelWait: Map<JobId, Need>;
  /** Every job the lane holds in `queued`, `waiting_gpu`, `waiting_model` or `running`: what it needs. */
  needs: Map<JobId, Need>;
  /** Bumped by every change of memory: a job waiting for a change is released only after one. */
  epoch: number;
  /** Jobs whose automatic load was refused since the last change of memory: not tried again until one. */
  autoRefused: Set<JobId>;
  /** Jobs with an automatic load queued or running. */
  autoLoading: Set<JobId>;
  /** What the demand listeners (`PartDemand.onChange`) hear after each change of the queue. */
  listeners: Set<() => void>;
  seq: number;
  /** The tail of the exclusive work: the drain of the queue, and an explicit engine stop, run one after another. */
  tail: Promise<void>;
  drainQueued: boolean;
  cancelRecheck: (() => void) | undefined;
  /** The GPU leases (`withGpu`) not yet finished, in arrival order: the one that holds the lane and the ones that wait. */
  leases: LeaseEntry[];
  spell: ReturnType<typeof makeSpell>;
  lastQueue: string;
  lastGpu: string;
}

/** Everything the scheduler's functions share. */
export interface Lane {
  readonly deps: SchedulerDeps;
  readonly pending: PendingJobs;
  readonly state: LaneState;
}

/**
 * Runs `work` after everything queued before it: drains of the queue and explicit engine stops never overlap, so an
 * engine is never stopped under a running job. Errors go to `onError`.
 */
export const exclusive = (lane: Lane, work: () => Promise<void>): Promise<void> => {
  const next = lane.state.tail.then(work).catch((error: unknown) => {
    lane.deps.onError(error);
  });
  lane.state.tail = next;
  return next;
};

/**
 * Like `exclusive`, but the caller gets the work's result — or its error — instead of `onError`: for an explicit command
 * (`system.stopEngine`) that must report what happened.
 */
export const exclusiveResult = <T>(lane: Lane, work: () => Promise<T>): Promise<T> => {
  const result = lane.state.tail.then(work);
  lane.state.tail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
};

/** The parts a job's gate or sweep reads: its keys. */
export const keysOf = (parts: readonly EnginePart[]): MemoryPartKey[] =>
  parts.map((part) => part.key);

/**
 * A job's parts as the lane reads them (`SchedulerDeps.partsOf`): none when the engine names none. A read that throws is
 * reported and answers `fallback` (the parts the job had: a failed re-read must not empty a need).
 */
export const partsFor = (
  lane: Lane,
  id: JobId,
  fallback: readonly EnginePart[] = [],
): readonly EnginePart[] => {
  try {
    return lane.deps.partsOf(id);
  } catch (failure) {
    lane.deps.onError(failure, id);
    return fallback;
  }
};

/** Whether the model runs on a provider's server (`SchedulerDeps.isRemoteModel`). */
export const isRemote = (lane: Lane, model: ModelId): boolean =>
  lane.deps.isRemoteModel?.(model) === true;

/** Whether a job the lane holds runs on a provider's server (its row's model is remote; a procedure's row names a local one). */
export const isRemoteJob = (lane: Lane, id: JobId): boolean => {
  const model = lane.deps.jobs.findById(id)?.model;
  return model !== undefined && isRemote(lane, model);
};

/**
 * The models whose parts are all held now: what the scheduler's `loaded` (derived) names. A remote model has no
 * parts to hold and is never named: nothing of it is in memory.
 */
export const loadedModels = (lane: Lane, held: ReadonlySet<MemoryPartKey>): Set<ModelId> => {
  const models = new Set<ModelId>();
  for (const need of lane.state.needs.values()) {
    const { model } = need.candidate;
    if (
      !models.has(model) &&
      !isRemote(lane, model) &&
      need.parts.every((part) => held.has(part.key))
    ) {
      models.add(model);
    }
  }
  return models;
};

/** The LLM tasks as `queue.status` lists them: the one that holds the lane first, then the waiting ones. */
const llmTasks = ({ state }: Lane): LlmTask[] =>
  [
    ...state.leases.filter((lease) => lease.record.state !== 'waiting'),
    ...state.leases.filter((lease) => lease.record.state === 'waiting'),
  ].map((lease) => lease.record);

/** The jobs of `queue.status` as the lane counts them: `queued`, `waiting_gpu` and `waiting_model`. */
const counts = (lane: Lane): { queued: number; waitingGpu: number; waitingModel: number } => ({
  ...lane.pending.counts(),
  waitingModel: lane.state.modelWait.size,
});

/** What `queue.status` shows of the queue now. */
export const queueStatus = (lane: Lane): QueueStatus => {
  const held = lane.deps.memory.held();
  const loading = lane.deps.memory.loading();
  const view: SpellView = lane.state.spell.view();
  const models = loadedModels(lane, held);
  const warming = [...lane.state.needs.values()].find((need) =>
    need.parts.some((part) => loading.has(part.key)),
  );
  return {
    paused: lane.state.paused,
    running: lane.state.current?.id ?? null,
    ...counts(lane),
    llm: llmTasks(lane),
    loaded: [...models],
    warming: warming?.candidate.model ?? null,
    spell: view.spell,
    turns: view.turns,
  };
};

/** Publishes `queue.status` when it differs from the last one published. */
export const publishQueue = (lane: Lane): void => {
  const status = queueStatus(lane);
  const text = JSON.stringify(status);
  if (text !== lane.state.lastQueue) {
    lane.state.lastQueue = text;
    lane.deps.bus.publish({ type: 'queue.status', data: status });
    for (const listener of [...lane.state.listeners]) {
      listener(); // the parts the queue needs may have changed: `PartDemand.onChange`
    }
  }
};

/** Publishes `gpu.status` when a reading differs from the last one published. */
export const publishGpu = (lane: Lane, gpu: GpuStatus | null): void => {
  const text = JSON.stringify(gpu);
  if (gpu !== null && text !== lane.state.lastGpu) {
    lane.state.lastGpu = text;
    lane.deps.bus.publish({ type: 'gpu.status', data: gpu });
  }
};

/** What a lane move may carry beside the state: the failure, or what a waiting job waits for. */
export interface MoveExtra {
  readonly error?: ErrorPayload;
  readonly waitingFor?: JobWaitingFor;
  /** A pause gives the interrupted job back its attempt (`JobTracker.move`). */
  readonly undoAttempt?: boolean;
}

/** Moves a job; a refused move (the row changed under us) goes to `onError` instead of throwing. */
export const moveJob = (lane: Lane, id: JobId, state: JobState, extra: MoveExtra = {}): boolean => {
  try {
    lane.deps.tracker.move(id, state, {
      ...(extra.error === undefined ? {} : { error: extra.error }),
      ...(extra.waitingFor === undefined ? {} : { waitingFor: extra.waitingFor }),
      ...(extra.undoAttempt === true ? { undoAttempt: true } : {}),
    });
    return true;
  } catch (failure) {
    lane.deps.onError(failure, id);
    return false;
  }
};

/** True while a job runs or a runnable one waits: an explicit engine stop is refused then. */
const isBusy = (lane: Lane): boolean =>
  lane.state.current !== undefined || (!lane.state.paused && lane.pending.counts().queued > 0);

/** Refuses an explicit engine stop while the lane is busy: it would cut the work off. @throws {AppError} `CONFLICT`. */
export const assertIdle = (lane: Lane, what: string): void => {
  if (isBusy(lane)) {
    // an agent reads this too, and the queue it sees may be shorter than the studio's: no job's id, no count
    throw new AppError('CONFLICT', `Cannot ${what} while the studio is at work: pause it first`, {
      details: { reason: 'busy' },
    });
  }
};

/** Builds a scheduler's shared state: an empty list and no lane item yet. */
export const makeLane = (deps: SchedulerDeps): Lane => {
  const state: LaneState = {
    paused: false,
    interrupted: false,
    pausedAt: undefined,
    stopped: false,
    current: undefined,
    acting: undefined,
    items: [],
    modelWait: new Map(),
    needs: new Map(),
    epoch: 0,
    autoRefused: new Set(),
    autoLoading: new Set(),
    listeners: new Set(),
    seq: 0,
    tail: Promise.resolve(),
    drainQueued: false,
    cancelRecheck: undefined,
    leases: [],
    spell: makeSpell(deps.clock, (id) => deps.jobs.findById(id)),
    lastQueue: '',
    lastGpu: '',
  };
  return {
    deps,
    pending: makePendingJobs(),
    state,
  };
};
