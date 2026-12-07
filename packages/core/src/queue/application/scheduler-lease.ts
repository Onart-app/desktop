import { AppError } from '@onart/contracts';

import { PAUSED } from '../domain/pause.ts';
import { exclusiveResult, publishQueue } from './scheduler-lane.ts';

import type { Lane, LeaseEntry } from './scheduler-lane.ts';
import type { LlmTask } from '@onart/contracts';

/** Who and what a GPU lease is: the part of the queue's `LlmTask` the caller knows. */
export type LeaseInfo = Pick<LlmTask, 'id' | 'kind' | 'label' | 'author' | 'projectId'>;

/**
 * What a lease decides at its own turn (`GpuLeaseOptions.need`): the label of its row. The runtime reads its settings here,
 * so the row names the model that the turn will start.
 */
export interface LeaseNeed {
  /** The row's new label in `queue.status` (published at once); absent = the label it has. */
  readonly label?: string;
}

/** What a GPU lease is told: its identity, and the caller's signal. */
export interface GpuLeaseOptions {
  /** The task as `queue.status` lists it. A live lease with the same id is a `CONFLICT`. */
  readonly lease: LeaseInfo;
  /**
   * Read at the lease's turn, before the task runs (a lease that waited behind a running job knows its label only then).
   * A throw goes to the caller like the task's own error: the task is not called.
   */
  readonly need?: () => Promise<LeaseNeed>;
  /**
   * The caller's signal. Aborted while the lease waits, the lease is dropped at once and never runs; aborted while the task
   * runs, the task gets the abort through its own signal.
   */
  readonly signal?: AbortSignal;
  /**
   * The lease is the helper's own upkeep (new start flags, a build switched in), not a start or a call: a pause leaves it to run
   * (`holdLeases`), as it does a load act asked during the pause. Absent = a `load` lease is the helper's start, which a pause
   * stops and holds until `resume` (a start asked during the pause runs).
   */
  readonly outlivesPause?: boolean;
  /**
   * When the lease's owner was asked (ms on the studio's clock), for a `load` lease whose lease comes after a look at the settings: a
   * pause that lands during the look holds the start all the same, when it was asked at or before the pause began (a tie counts as
   * before). Absent = the lease counts as asked when it is made, so a pause holds only the starts already on the list.
   */
  readonly askedAt?: number;
  /**
   * Heard by a `load` lease's owner: `true` when a pause holds the lease (it waits for `resume` instead of running, so a newer
   * request must not widen it), `false` when `resume` releases it.
   */
  readonly onHeld?: (held: boolean) => void;
}

const cancelled = (what: string): AppError => new AppError('CANCELLED', what);

/** Takes a lease off the lane's list; its caller's abort listener goes with it. */
const forget = (lane: Lane, entry: LeaseEntry): void => {
  lane.state.leases = lane.state.leases.filter((item) => item !== entry);
  entry.detach();
};

/** Drops a waiting lease: out of the list, the caller rejected now, the queue restarted by the caller of this. */
const dropWaiting = (lane: Lane, entry: LeaseEntry, what: string): void => {
  forget(lane, entry);
  publishQueue(lane);
  entry.drop(cancelled(what));
};

/**
 * Takes an LLM task off (`llm.cancel`): a waiting lease is dropped before it runs and its caller gets `CANCELLED` at once;
 * a running one is aborted, so its HTTP call ends and its caller gets `CANCELLED`. A `load` lease is taken off the same
 * way (its start is ended by the runtime, which keeps its process record). False for an unknown one.
 */
export const cancelLease = (lane: Lane, id: string, kick: () => void): boolean => {
  const entry = lane.state.leases.find((item) => item.record.id === id);
  if (entry === undefined) {
    return false;
  }
  if (entry.record.state === 'waiting') {
    dropWaiting(lane, entry, 'The call was taken off the queue');
    kick();
    return true;
  }
  if (entry.record.state === 'running') {
    entry.cancelled = true; // a pause that aborted it first no longer parks it
    entry.controller.abort();
    return true;
  }
  return false;
};

/**
 * Gives a waiting or running lease a new label, published at once (`Scheduler.relabelLease`). False for one that is over or
 * unknown.
 */
export const relabelLease = (lane: Lane, id: string, label: string): boolean => {
  const entry = lane.state.leases.find((item) => item.record.id === id);
  if (
    entry === undefined ||
    (entry.record.state !== 'waiting' && entry.record.state !== 'running')
  ) {
    return false;
  }
  entry.record = { ...entry.record, label };
  publishQueue(lane);
  return true;
};

/** `stop`: waiting leases are dropped, running tasks aborted, so the studio does not wait for an LLM call. */
export const abortLeases = (lane: Lane): void => {
  for (const entry of [...lane.state.leases]) {
    if (entry.record.state === 'waiting') {
      dropWaiting(lane, entry, 'The studio is stopping');
    } else {
      entry.cancelled = true;
      entry.controller.abort();
    }
  }
};

/**
 * A pause's hold on the leases (`Scheduler.pause`): a running helper call is aborted with `PAUSED`, which ends its HTTP request, and
 * waits again where it stands in the arrival order (`serve`); a `load` lease (the helper's start, which the memory did not take
 * off) is held the same way: aborted while it runs, its server killed, and kept on the list while it waits. A call or a held start
 * that waits or reaches its turn during the pause is parked by its own turn (`serve`); a start asked during the pause is not held,
 * and one asked before it whose lease is made after it is (`withGpu`, `GpuLeaseOptions.askedAt`).
 */
export const holdLeases = (lane: Lane): void => {
  for (const entry of [...lane.state.leases]) {
    if (entry.outlivesPause) {
      continue; // the helper's upkeep runs through the pause
    }
    if (entry.record.kind === 'load') {
      entry.held = true;
      entry.onHeld?.(true);
    }
    if (entry.record.state === 'running') {
      entry.controller.abort(PAUSED);
    }
  }
};

/**
 * Runs the parked calls and held starts again, in arrival order, before the queue's jobs (`Scheduler.resume`): each takes its turn on
 * the lane as a new call does. One whose abort has not settled yet is not parked: it runs again inside its own turn when it settles
 * (`serve`), so it keeps its place ahead of the leases that came after it.
 */
export const releaseLeases = (lane: Lane): void => {
  for (const entry of [...lane.state.leases]) {
    if (entry.held) {
      entry.held = false;
      entry.onHeld?.(false);
    }
    if (entry.parked) {
      entry.parked = false;
      entry.rerun();
    }
  }
};

/**
 * True for a helper start the pause that holds the lane overtook: asked at or before the pause began, its lease made after (it was
 * reading its settings). The helper's upkeep, a start asked after the pause began and a lease with no `askedAt` are not.
 */
const overtakenByPause = ({ state }: Lane, options: GpuLeaseOptions): boolean =>
  state.interrupted &&
  options.lease.kind === 'load' &&
  options.outlivesPause !== true &&
  options.askedAt !== undefined &&
  state.pausedAt !== undefined &&
  options.askedAt <= state.pausedAt;

/** The task's own state and time, published at once. */
const begin = (lane: Lane, entry: LeaseEntry): void => {
  entry.record = {
    ...entry.record,
    state: 'running',
    startedAt: lane.deps.clock.now().toISOString(),
  };
  publishQueue(lane);
};

/** What the lane's turn of a lease needs: the entry, the task to run, the options and how to answer the caller. */
interface Serving<T> {
  readonly entry: LeaseEntry;
  readonly task: (signal: AbortSignal) => Promise<T>;
  readonly options: GpuLeaseOptions;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
}

/** True when a pause (and nothing else) aborted the call or start, which then waits again instead of failing. */
const pausedOut = (entry: LeaseEntry, callerSignal: AbortSignal | undefined): boolean =>
  entry.controller.signal.reason === PAUSED && !entry.cancelled && callerSignal?.aborted !== true;

/**
 * Reads the lease's need (if it has one) and puts its label on the row; the task then runs with the lease's own abort and
 * the caller's signal joined. Every error goes to the caller, except the abort of a pause: that answers `paused` and the call
 * waits again (nothing is cooled down or made room for: a call with the LLM loaded stays where it is).
 */
const attempt = async <T>(
  lane: Lane,
  { entry, task, options, resolve, reject }: Serving<T>,
): Promise<'done' | 'paused'> => {
  try {
    const turn: LeaseNeed = options.need === undefined ? {} : await options.need();
    if (turn.label !== undefined && turn.label !== entry.record.label) {
      relabelLease(lane, entry.record.id, turn.label);
    }
    const own = entry.controller.signal;
    if (pausedOut(entry, options.signal)) {
      return 'paused';
    }
    if (own.aborted || options.signal?.aborted === true) {
      throw cancelled('The call was cancelled before it reached the LLM');
    }
    resolve(
      await task(options.signal === undefined ? own : AbortSignal.any([own, options.signal])),
    );
  } catch (error) {
    if (pausedOut(entry, options.signal)) {
      return 'paused';
    }
    reject(error);
  }
  return 'done';
};

/** A lease a pause stopped goes back to waiting: its record as it was queued, and a fresh abort for its next run. */
const waitAgain = (lane: Lane, entry: LeaseEntry): void => {
  const { id, kind, label, author, projectId, createdAt } = entry.record;
  entry.record = {
    id,
    kind,
    label,
    author,
    ...(projectId === undefined ? {} : { projectId }),
    state: 'waiting',
    createdAt,
  };
  entry.controller = new AbortController();
  publishQueue(lane);
};

/**
 * Runs the lease's attempt; a pause that aborted it sends it back to waiting. Answers `parked` when the pause still holds the lane
 * (`resume` runs it again), else tries again at once, inside the same turn: `resume` came before the abort settled, so nothing holds
 * it back and nothing queued behind it may go first.
 */
const attemptsUntilDone = async <T>(
  lane: Lane,
  serving: Serving<T>,
): Promise<'done' | 'parked'> => {
  const { entry } = serving;
  begin(lane, entry);
  if ((await attempt(lane, serving)) === 'done') {
    return 'done';
  }
  waitAgain(lane, entry);
  if (lane.state.interrupted) {
    entry.parked = true;
    return 'parked';
  }
  return attemptsUntilDone(lane, serving);
};

/**
 * The lane's turn of a lease: marks it running, runs it, and drops it from the list as soon as the task ends. A pause parks a
 * call or a held start instead: it stays on the list, waiting, until `resume`. A lease the pause aborted runs again at once, still
 * holding the lane, when the resume came before its abort settled: it answers before the leases queued behind it. Never throws:
 * every error goes to the caller.
 */
const serve = async <T>(lane: Lane, serving: Serving<T>): Promise<void> => {
  const { entry, reject } = serving;
  const { state } = lane;
  if (!state.leases.includes(entry)) {
    return; // dropped while it waited: the caller already has its CANCELLED
  }
  if (state.stopped) {
    forget(lane, entry);
    reject(cancelled('The studio is stopping'));
    return;
  }
  if (state.interrupted && (entry.record.kind !== 'load' || entry.held)) {
    entry.parked = true; // a call, or a start the pause holds, waits for `resume`; a start asked during the pause runs
    return;
  }
  if ((await attemptsUntilDone(lane, serving)) === 'parked') {
    return;
  }
  forget(lane, entry);
  publishQueue(lane);
};

/**
 * Runs `task` (a call to the local LLM, or the studio's LLM start) while it holds the GPU lane (whoever
 * reached the GPU first keeps it until done). It waits for the running job to finish and no new job starts meanwhile, so
 * it goes before the queued ones. `queue.status` lists it in `llm` (`waiting`, `running`). `kick` restarts the queue after.
 * @throws {AppError} `CANCELLED` when the studio stops, the caller aborts or `cancelLease` drops it before the task ran (or
 * aborts it while it runs); `CONFLICT` for a live lease with the same id; the task's own error otherwise.
 */
export const withGpu = <T>(
  lane: Lane,
  task: (signal: AbortSignal) => Promise<T>,
  options: GpuLeaseOptions,
  kick: () => void,
): Promise<T> => {
  const { state, deps } = lane;
  if (state.stopped) {
    return Promise.reject(cancelled('The studio is stopping'));
  }
  if (options.signal?.aborted === true) {
    return Promise.reject(cancelled('The call was cancelled before the GPU was free'));
  }
  if (state.leases.some((item) => item.record.id === options.lease.id)) {
    return Promise.reject(
      new AppError('CONFLICT', `The task ${options.lease.id} is already on the queue`),
    );
  }
  return new Promise<T>((resolve, reject) => {
    const entry: LeaseEntry = {
      record: {
        ...options.lease,
        state: 'waiting',
        createdAt: deps.clock.now().toISOString(),
      },
      controller: new AbortController(),
      drop: reject,
      parked: false,
      cancelled: false,
      outlivesPause: options.outlivesPause === true,
      held: overtakenByPause(lane, options),
      onHeld: options.onHeld,
      detach: () => undefined,
      rerun: () => undefined,
    };
    state.leases.push(entry);
    if (entry.held) {
      options.onHeld?.(true); // before its first turn: a newer request must not widen it, and `serve` parks it
    }
    publishQueue(lane);
    // a running task hears the caller's abort through its joined signal; only a waiting (or parked) lease is dropped here
    const onAbort = (): void => {
      if (entry.record.state === 'waiting' && state.leases.includes(entry)) {
        dropWaiting(lane, entry, 'The call was cancelled before the GPU was free');
        kick();
      }
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    entry.detach = () => {
      options.signal?.removeEventListener('abort', onAbort);
    };
    entry.rerun = () => {
      void exclusiveResult(lane, () => serve(lane, { entry, task, options, resolve, reject }))
        .catch((error: unknown) => {
          deps.onError(error);
        })
        .finally(kick);
    };
    entry.rerun();
  });
};
