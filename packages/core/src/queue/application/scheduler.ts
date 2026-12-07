import { AppError } from '@onart/contracts';

import { workMbOf } from '../domain/gpu-gate.ts';
import { PAUSED, STOPPING } from '../domain/pause.ts';
import { pickNext } from '../domain/scheduling.ts';
import { stopEngines } from './scheduler-engines.ts';
import { passGate } from './scheduler-gate.ts';
import { execute } from './scheduler-run.ts';
import {
  countWaiting,
  markNoReload,
  requestItem,
  sweep,
  takeBackAutoLoads,
} from './scheduler-load.ts';
import {
  abortLeases,
  cancelLease,
  holdLeases,
  relabelLease,
  releaseLeases,
  withGpu,
} from './scheduler-lease.ts';
import {
  exclusive,
  isRemoteJob,
  loadedModels,
  makeLane,
  moveJob,
  partsFor,
  publishQueue,
  queueStatus,
} from './scheduler-lane.ts';

import type { EngineEntry } from '../../engines/index.ts';
import type { PartDemand, TurnAct } from '../../memory/index.ts';
import type { Lane, LaneItem, Need, SchedulerDeps } from './scheduler-lane.ts';
import type { GpuLeaseOptions } from './scheduler-lease.ts';
import type { EngineKind, JobId, QueueStatus } from '@onart/contracts';

/** The GPU lane: one job at a time, in priority order, behind the room gate. */
export interface Scheduler {
  /** Adds a `queued` job (an unknown or already moved one is ignored); after `stop` it cancels the job. */
  readonly enqueue: (id: JobId) => void;
  /**
   * Cancels a job: a waiting one is removed and `cancelled` at once, the running one is aborted and ends `cancelled` as soon
   * as its engine stops. False when the scheduler holds no such job.
   */
  readonly cancel: (id: JobId) => boolean;
  /**
   * Cancels every job that has not started (`queued`, `waiting_gpu` and `waiting_model`) in one step, with one
   * `queue.status` published; the running job keeps going. Returns the ids in the order the lane would have run them.
   * `keep` names jobs to leave waiting (an agent's clear leaves the anonymous session's).
   */
  readonly cancelPending: (keep?: (id: JobId) => boolean) => JobId[];
  /** What `queue.status` shows of the queue. */
  readonly status: () => QueueStatus;
  /**
   * Puts the load out and holds the queue until `resume`: the running job is interrupted the way a cancel stops it and goes back
   * to the head of the queue, waiting (its attempt not counted, no error, no frame), and no automatic load of a waiting job starts.
   * A running helper call stops and waits again with the others, first among them, and every call waits until `resume` (no caller
   * fails); the helper's start is killed (its server ends at once) and waits for `resume` with them, in its place, also when it
   * was asked before the pause and its lease is made after it (`GpuLeaseOptions.askedAt`), while a start asked during the pause
   * runs; a model's load stops at its next part (the part being read stays held, the parts not begun and the acts waiting for the
   * lane are taken off: the user's and the agents' wait for `resume` reading `waiting`, a job's automatic load leaves with the cause
   * `pause`). Nothing held is freed.
   */
  readonly pause: () => QueueStatus;
  /**
   * Holds the queue for a reason of the caller's own (a gallery move): the running job finishes and none starts until `resume`.
   * Nothing is interrupted.
   */
  readonly hold: () => QueueStatus;
  /**
   * Releases the queue after `pause` or `hold`: the parked helper starts and calls run again first, in the order they arrived (a
   * start the pause stopped before the calls behind it, and a lease whose abort settles after the resume keeps its place), then
   * the interrupted job with its seed, then the rest in order; a start that was cancelled, unloaded or replaced during the pause is
   * not run; the loads the user or an agent asked for that the pause took off are asked again, in the order they were asked, before
   * the jobs (a cancel, an unload or a newer load of their part during the pause took them off); a job's automatic loads are asked
   * again by the sweep.
   */
  readonly resume: () => QueueStatus;
  /**
   * Runs a memory act as a lane item — a load or an unload the user or an agent asked for, an idle step, the restore after a
   * job: after the running job, before the queued ones, so the engine never meets it beside a job. `work` judges
   * and queues the act and gives its answer; the turn lasts until `settled`. Resolves with the answer as soon as `work` has it
   * (a failure after that is the parts' own, shown on their rows). `options.signal` takes the act off while it waits. This is
   * memory's `GpuTurn.run`; an act made inside a lane item (a job's automatic load, an OOM recovery) takes no second turn.
   * @throws {AppError} `CANCELLED` when the signal aborts first or the studio stops; what `work` throws.
   */
  readonly act: <T>(
    work: (signal: AbortSignal) => Promise<TurnAct<T>>,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<T>;
  /**
   * True while a job runs, a helper call holds the lane, an act runs or waits for its turn, or an engine stops: a memory act
   * asked for now waits (memory's `GpuTurn.held`).
   */
  readonly held: () => boolean;
  /**
   * Stops every engine that is up, whoever started it (`system.stopEngine`, read from each engine's own state); the next
   * job starts it afresh. Returns the engine kinds that were up; a `failed` engine is stopped too, so its restart is off,
   * but not named; a stopped one is not called.
   * @throws {AppError} `CONFLICT` while a job runs or a runnable one waits, `ENGINE_FAILED` when an engine would not stop.
   */
  readonly stopEngines: () => Promise<readonly EngineKind[]>;
  /**
   * {@link Scheduler.stopEngines} if `allowed` says so, asked on the lane: a reading taken in its turn sees what the acts before it
   * loaded, so a setting's stop never takes a part just brought in. A rejected `allowed` rejects, and nothing stops.
   */
  readonly stopEnginesIf: (allowed: () => Promise<boolean>) => Promise<readonly EngineKind[]>;
  /**
   * Starts the engine processes of `entries` with no job and loads no model: a lane item, after the running job and
   * before the queued ones, so a start never meets a memory act. An engine that runs is left as it is. Returns the engine
   * kinds, in order.
   * @throws {AppError} what an engine throws when it cannot start (`ENGINE_UNAVAILABLE` when it is not installed), `CANCELLED`
   * when the studio stops first.
   */
  readonly startEngines: (entries: readonly EngineEntry[]) => Promise<readonly EngineKind[]>;
  /** Cancels every waiting job, aborts the running and loading ones, and resolves when they ended. */
  readonly stop: () => Promise<void>;
  /**
   * Runs `task` (a call to the local LLM, or the studio's LLM start) while it holds the GPU lane: after the running job, before
   * the queued ones (`scheduler-lease.ts`). The task is an entry of `status().llm` until it ends.
   * @throws {AppError} `CANCELLED` when the studio stops, `options.signal` aborts or `cancelLease` drops it before it ran (or
   * aborts it while it runs), `CONFLICT` for a live lease with the same id.
   */
  readonly withGpu: <T>(
    task: (signal: AbortSignal) => Promise<T>,
    options: GpuLeaseOptions,
  ) => Promise<T>;
  /** Takes an LLM task off (`llm.cancel`): a waiting one is dropped at once, a running one is aborted. False when unknown. */
  readonly cancelLease: (id: string) => boolean;
  /** Gives a waiting or running LLM task a new label in `queue.status` (published at once). False when it is over or unknown. */
  readonly relabelLease: (id: string, label: string) => boolean;
  /** The parts the live jobs need (running, queued and waiting), as memory's `PartDemand`. */
  readonly demand: PartDemand;
}

/** Looks at the gate again after `gatePollMs`: foreign VRAM may have been released meanwhile. */
const recheckLater = (lane: Lane, kick: () => void): void => {
  lane.state.cancelRecheck?.();
  lane.state.cancelRecheck = lane.deps.timers.after(lane.deps.settings.gatePollMs, () => {
    lane.state.cancelRecheck = undefined;
    kick();
  });
};

/**
 * True while the lane must not start jobs: stopped for good, paused until `resume`, or a GPU lease holds it (it waits or
 * runs). Lane items (Load, Unload) are not held by these: an act asked during a pause runs, and a pause takes off only the loads
 * that were there before it (`hold`).
 */
const halted = ({ state }: Lane): boolean =>
  state.stopped || state.paused || state.leases.length > 0;

/**
 * True while something holds the lane or waits for it ahead of a new act: a job runs, a GPU lease waits or runs, or a lane item
 * (an act, a job's automatic load) runs or waits (`Scheduler.held`).
 */
const isHeld = ({ state }: Lane): boolean =>
  state.current !== undefined ||
  state.leases.length > 0 ||
  state.acting !== undefined ||
  state.items.length > 0;

/** Runs one Load or Unload item, settling its caller. */
const runItem = async (lane: Lane, item: LaneItem): Promise<void> => {
  const controller = new AbortController();
  lane.state.acting = { controller };
  try {
    await item.run(controller.signal);
    item.resolve();
  } catch (error) {
    item.reject(error);
  } finally {
    lane.state.acting = undefined;
    publishQueue(lane);
  }
};

/**
 * Runs the lane until nothing can run: the sweep of memory, the Load and Unload items (each one between two jobs), then the
 * next job the gate lets go. Stops at the first job the gate holds, a pause, a lease or `stop`.
 */
const drain = async (lane: Lane, kick: () => void): Promise<void> => {
  const { pending, deps, state } = lane;
  while (!state.stopped) {
    sweep(lane);
    const item = state.items.shift();
    if (item !== undefined) {
      await runItem(lane, item);
      continue;
    }
    if (halted(lane)) {
      break;
    }
    const next = pickNext(
      pending.candidates(),
      loadedModels(lane, deps.memory.held()),
      deps.clock.now().getTime(),
    );
    if (next === undefined) {
      break;
    }
    const open = await passGate(lane, next);
    if (halted(lane) || state.items.length > 0 || !pending.has(next.id)) {
      continue; // cancelled, paused or stopped while the GPU was read, or an act asked for its turn ahead of this job: look again
    }
    if (!open) {
      recheckLater(lane, kick);
      break;
    }
    state.cancelRecheck?.();
    state.cancelRecheck = undefined;
    await execute(lane, next);
  }
};

/** Asks for a drain after whatever runs now; one queued drain is enough. */
const kick = (lane: Lane): void => {
  if (lane.state.drainQueued) {
    return;
  }
  lane.state.drainQueued = true;
  void exclusive(lane, () => {
    lane.state.drainQueued = false;
    return drain(lane, () => {
      kick(lane);
    });
  });
};

const enqueue = (lane: Lane, id: JobId): void => {
  const job = lane.deps.jobs.findById(id);
  if (job?.state !== 'queued') {
    return;
  }
  if (lane.state.stopped) {
    moveJob(lane, id, 'cancelled');
    return;
  }
  lane.state.seq += 1;
  const parts = partsFor(lane, id);
  const need: Need = {
    candidate: {
      id,
      priority: job.priority,
      model: job.model,
      seq: lane.state.seq,
      createdAtMs: Date.parse(job.createdAt),
    },
    parts,
    reloadOk: true,
    wakeEpoch: lane.state.epoch,
    workMb: workMbOf(lane.deps.activationMbOf?.(job)),
  };
  lane.state.needs.set(id, need);
  lane.pending.add(need.candidate);
  lane.state.spell.add(job);
  sweep(lane); // a job whose parts are not held waits for them at once, also while another job runs or a load holds the lane
  kick(lane);
};

/**
 * Forgets what a job the lane drops held: its need, its refusal, and an automatic load it asked for. The load's queued item
 * is dropped before it runs (its caller hears `CANCELLED`); one in flight finishes its part in flight.
 */
const dropNeed = (lane: Lane, id: JobId): void => {
  const { state } = lane;
  state.needs.delete(id);
  state.autoRefused.delete(id);
  state.autoLoading.delete(id);
  const kept: LaneItem[] = [];
  for (const item of state.items) {
    if (item.owner === id) {
      item.reject(new AppError('CANCELLED', 'The job was cancelled before its load ran'));
    } else {
      kept.push(item);
    }
  }
  state.items = kept;
};

const cancel = (lane: Lane, id: JobId): boolean => {
  if (lane.pending.remove(id) !== undefined || lane.state.modelWait.delete(id)) {
    dropNeed(lane, id);
    moveJob(lane, id, 'cancelled');
    publishQueue(lane);
    kick(lane); // an emptied queue has nothing to hold back
    return true;
  }
  if (lane.state.current?.id === id) {
    lane.state.current.ending = 'cancel'; // also after a pause that has begun to stop it: the cancel wins
    lane.state.current.controller.abort();
    return true;
  }
  return false;
};

/**
 * Sets the queue's hold; `interrupt` also stops the job that runs, through the abort a cancel uses, so the engine puts the
 * load out at its next step, and takes back the automatic loads not yet begun. A job that was already ending (a cancel, or its
 * own end) is left to it.
 */
const hold = (lane: Lane, interrupt: boolean): QueueStatus => {
  const { state } = lane;
  state.paused = true;
  if (interrupt) {
    state.interrupted = true;
    state.pausedAt = lane.deps.clock.now().getTime(); // before the leases: a start asked before it is held even when its lease comes later
    takeBackAutoLoads(lane);
    lane.deps.memory.takeLoadsOff(); // before the leases: a helper's start the memory owns ends through its own item
    holdLeases(lane);
    const { current } = state;
    // a remote job is a paid call: a pause lets it finish (aborting it would charge it and run it again on resume), and holds what follows
    const mayInterrupt = current !== undefined && !isRemoteJob(lane, current.id);
    if (current !== undefined && mayInterrupt && current.ending === undefined) {
      current.ending = 'pause';
      current.controller.abort(PAUSED);
    }
  }
  publishQueue(lane);
  return queueStatus(lane);
};

/**
 * Releases the hold of `pause` and `hold`; the interrupted job runs again in its old place, then the rest. The calls and starts the
 * pause held come first, then the loads it took off (items run before jobs), then the jobs.
 */
const release = (lane: Lane): QueueStatus => {
  const { state } = lane;
  const wasInterrupted = state.interrupted;
  state.paused = false;
  state.interrupted = false;
  state.pausedAt = undefined;
  releaseLeases(lane); // the parked calls take their turns before the jobs
  if (wasInterrupted && !state.stopped) {
    lane.deps.memory.giveLoadsBack(); // each load the pause held queues its lane item now, before `kick` drains
  }
  publishQueue(lane);
  kick(lane);
  return queueStatus(lane);
};

const cancelPending = (lane: Lane, keep: (id: JobId) => boolean = () => false): JobId[] => {
  const queued = lane.pending.candidates().filter((candidate) => !keep(candidate.id));
  const modelWaiting = [...lane.state.modelWait].filter(([id]) => !keep(id));
  for (const candidate of queued) {
    lane.pending.remove(candidate.id);
  }
  for (const [id] of modelWaiting) {
    lane.state.modelWait.delete(id);
  }
  const waiting = [...queued, ...modelWaiting.map(([, need]) => need.candidate)];
  const ordered = waiting
    .sort((a, b) => b.priority - a.priority || a.seq - b.seq)
    .map((candidate) => candidate.id);
  for (const id of ordered) {
    dropNeed(lane, id);
    moveJob(lane, id, 'cancelled');
  }
  if (ordered.length > 0) {
    publishQueue(lane);
    kick(lane);
  }
  return ordered;
};

/** Stops the lane for good: its waiting jobs and items are cancelled, the running job and the load are aborted. */
const stop = async (lane: Lane, unsubscribe: () => void): Promise<void> => {
  const { state } = lane;
  state.stopped = true;
  unsubscribe();
  state.cancelRecheck?.();
  for (const candidate of lane.pending.clear()) {
    dropNeed(lane, candidate.id);
    moveJob(lane, candidate.id, 'cancelled');
  }
  for (const [id, need] of state.modelWait) {
    dropNeed(lane, need.candidate.id);
    moveJob(lane, id, 'cancelled');
  }
  state.modelWait.clear();
  for (const item of state.items.splice(0)) {
    item.reject(new AppError('CANCELLED', 'The studio is stopping'));
  }
  if (state.current !== undefined) {
    state.current.ending = 'cancel';
    // only a remote job reads the reason: a local job is aborted as it always was
    state.current.controller.abort(isRemoteJob(lane, state.current.id) ? STOPPING : undefined);
  }
  state.acting?.controller.abort();
  abortLeases(lane);
  publishQueue(lane);
  await state.tail;
};

/** `Scheduler.act`: the answer of `work` out of a lane item that stays open until the act is settled. */
const actWithAnswer = <T>(
  lane: Lane,
  work: (signal: AbortSignal) => Promise<TurnAct<T>>,
  waitSignal: AbortSignal | undefined,
): Promise<T> => {
  if (lane.state.stopped) {
    return Promise.reject(new AppError('CANCELLED', 'The studio is stopping'));
  }
  return new Promise<T>((resolve, reject) => {
    const done = requestItem(
      lane,
      async (signal) => {
        const { answer, settled } = await work(signal);
        resolve(answer);
        await settled;
      },
      undefined,
      waitSignal,
    );
    done.catch(reject); // after the answer a late rejection is the parts' own (their rows), and `reject` then does nothing
    kick(lane);
  });
};

/** `system.startEngine`: a lane item that brings each engine up; refused once the studio stops. */
const startEngines = (
  lane: Lane,
  entries: readonly EngineEntry[],
): Promise<readonly EngineKind[]> =>
  actWithAnswer(
    lane,
    async () => {
      for (const entry of entries) {
        await entry.engine.ensureRunning();
      }
      return { answer: entries.map((entry) => entry.engine.kind), settled: Promise.resolve() };
    },
    undefined,
  );

/**
 * Builds the job scheduler. Pure decisions live in `domain/` (`pickNext`,
 * `decideGate`, `decideRecovery`); this wires them to the job tracker, the engines, the model memory and the clock. Keeps
 * no state across restarts: the studio cancels the jobs a restart left behind. The idle deadlines are `core/memory`'s.
 */
export const makeScheduler = (deps: SchedulerDeps): Scheduler => {
  const lane = makeLane(deps);
  const unsubscribe = deps.memory.onChange((cause) => {
    if (cause?.kind === 'engine-exit') {
      markNoReload(lane); // before the sweep: a part lost to an engine exit is not reloaded by itself, whoever stopped it
    }
    lane.state.epoch += 1; // a change releases a waiting job, and a refused automatic load may be tried again
    lane.state.autoRefused.clear();
    sweep(lane); // the queue's words follow memory at once, also while a load item or a job holds the drain
    kick(lane);
  });
  return {
    enqueue: (id) => {
      enqueue(lane, id);
    },
    cancel: (id) => cancel(lane, id),
    cancelPending: (keep) => cancelPending(lane, keep),
    status: () => queueStatus(lane),
    pause: () => hold(lane, true),
    hold: () => hold(lane, false),
    resume: () => release(lane),
    act: (work, options) => actWithAnswer(lane, work, options?.signal),
    held: () => isHeld(lane),
    stopEngines: () => stopEngines(lane),
    stopEnginesIf: (allowed) => stopEngines(lane, allowed),
    startEngines: (entries) => startEngines(lane, entries),
    stop: () => stop(lane, unsubscribe),
    withGpu: (task, options) =>
      withGpu(lane, task, options, () => {
        kick(lane);
      }),
    cancelLease: (id) =>
      cancelLease(lane, id, () => {
        kick(lane);
      }),
    relabelLease: (id, label) => relabelLease(lane, id, label),
    demand: {
      waiting: () => countWaiting(lane),
      needed: () =>
        new Set(
          [...lane.state.needs.values()].flatMap((need) => need.parts.map((part) => part.key)),
        ),
      onChange: (listener) => {
        lane.state.listeners.add(listener);
        return () => {
          lane.state.listeners.delete(listener);
        };
      },
    },
  };
};
