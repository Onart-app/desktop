import { AppError, partLoadType, RoomSchema } from '@onart/contracts';

import { actCause, isUnknownPartError, unknownPartError } from '../../memory/index.ts';
import { isPausedError, PAUSED } from '../domain/pause.ts';
import { keysOf, moveJob, publishQueue } from './scheduler-lane.ts';

import type { EnginePart, MemoryConfig } from '../../memory/index.ts';
import type { Lane, LaneItem, Need } from './scheduler-lane.ts';
import type { JobId, JobWaitingFor, MemoryCause, MemoryPartKey } from '@onart/contracts';

/** The «Автоматично» switches as the sweep reads them. */
type Switches = ReturnType<MemoryConfig['autoLoad']>;

/** True when the part's type is «Автоматично»: a job's load of it needs no click. */
const isAuto = (switches: Switches, part: EnginePart): boolean => switches[partLoadType(part)];

/** The parts of a job that are not held now, in graph order. */
const missingOf = (lane: Lane, need: Need): EnginePart[] => {
  const held = lane.deps.memory.held();
  return need.parts.filter((part) => !held.has(part.key));
};

/** How many live jobs wait for a part that is not held: what `PartDemand.waiting` says (the engine-exit alert's count). */
export const countWaiting = (lane: Lane): number =>
  [...lane.state.needs.values()].filter((need) => missingOf(lane, need).length > 0).length;

/**
 * Parks a job picked to run whose parts are not all held after all (a part left memory or began to load while the gate was
 * read): it reads «модель завантажується» or «модель не в памʼяті», never `running`. True when it was parked.
 */
export const parkIfMissing = (lane: Lane, id: JobId): boolean => {
  const need = lane.state.needs.get(id);
  const missing = need === undefined ? [] : missingOf(lane, need);
  if (need === undefined || missing.length === 0) {
    return false;
  }
  park(lane, need, missing);
  return true;
};

/**
 * What a job waits for, as the row says it. `auto` is true only while a load will come without a click: a
 * missing part is of an «Автоматично» type, the job may be reloaded (`need.reloadOk`) and the room did not refuse it.
 */
const waitingForOf = (
  lane: Lane,
  id: JobId,
  need: Need,
  missing: readonly EnginePart[],
): JobWaitingFor => {
  const switches = lane.deps.config.autoLoad();
  const loading = lane.deps.memory.loading();
  return {
    kind: 'model',
    keys: keysOf(missing),
    auto:
      need.reloadOk &&
      !lane.state.autoRefused.has(id) &&
      missing.some((part) => isAuto(switches, part)),
    loading: lane.state.autoLoading.has(id) || missing.some((part) => loading.has(part.key)),
  };
};

/**
 * Queues a Load or Unload of memory between two jobs (the lane item): it runs after the job that is running and before the
 * queued ones. The caller's promise settles when the act is done (`kick` starts the drain that runs it). `waitSignal` takes
 * the item off while it still waits for its turn (its caller hears `CANCELLED`); an item that runs is not stopped by it.
 */
export const requestItem = (
  lane: Lane,
  run: LaneItem['run'],
  owner?: JobId,
  waitSignal?: AbortSignal,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const item: LaneItem = { run, owner, resolve, reject };
    lane.state.items.push(item);
    waitSignal?.addEventListener(
      'abort',
      () => {
        const at = lane.state.items.indexOf(item);
        if (at >= 0) {
          lane.state.items.splice(at, 1);
          reject(new AppError('CANCELLED', 'The act was cancelled before its turn'));
        }
      },
      { once: true },
    );
  });

/**
 * Parks a job whose parts are not in memory: it leaves the GPU queue for `waiting_model` with what it waits for. The job
 * is released only by a later change of memory (`epoch`), so a part that the engine reports missing but memory still
 * shows held does not spin the queue.
 */
export const park = (lane: Lane, need: Need, missing: readonly EnginePart[]): void => {
  const { state } = lane;
  const id = need.candidate.id;
  need.wakeEpoch = state.epoch; // released by the next change of memory, not by this one
  lane.pending.remove(id);
  state.modelWait.set(id, need);
  moveJob(lane, id, 'waiting_model', { waitingFor: waitingForOf(lane, id, need, missing) });
};

/**
 * Marks every job the lane holds as not to be reloaded by «Автоматично»: a part left memory under it, so
 * the next load is an act of the user's or an agent's.
 */
export const markNoReload = (lane: Lane): void => {
  for (const need of lane.state.needs.values()) {
    need.reloadOk = false;
  }
};

/** True for the refusal of a load for want of room: `GPU_BUSY` with `details.reason` `no-room` (contracts `errors.ts`). */
const isNoRoom = (error: unknown): error is AppError =>
  error instanceof AppError && error.code === 'GPU_BUSY' && error.details?.reason === 'no-room';

/**
 * True for a refusal of a place the user fixed (`vram` or `ram`): the room the error carries says `fixed`. Waiting
 * cannot mend it by itself, so the job fails with the error; an `auto` refusal is only waited out.
 */
const isFixedRefusal = (error: unknown): error is AppError =>
  isNoRoom(error) && RoomSchema.safeParse(error.details?.room).data?.fixed === true;

/**
 * Ends a waiting job at once with `error` as its failure: a graph that names a part the memory does not know (no load could
 * ever give it), or a part whose fixed place does not fit (the user chose the place, so the job says so instead of waiting).
 */
const failWaiting = (lane: Lane, id: JobId, error: AppError): void => {
  const { state } = lane;
  if (!state.modelWait.delete(id)) {
    return; // cancelled or started meanwhile
  }
  state.needs.delete(id);
  state.autoRefused.delete(id);
  moveJob(lane, id, 'failed', { error: error.toPayload() });
};

/**
 * The Load of a job's automatic parts, each at the place chosen for it: `auto` puts it in VRAM when it
 * fits or room can be made, else in RAM, and frees RAM itself when that is short; a fixed place loads only there. A refusal of
 * `auto` for room leaves the job waiting for the next change of memory; a refusal of a fixed place fails the job with the
 * room's error. A load that failed or was cancelled is not tried again by itself: the failure is itself a change of
 * memory, so a retry on change would load, fail and load again with no end.
 */
const autoLoad = async (
  lane: Lane,
  id: JobId,
  keys: readonly MemoryPartKey[],
  signal: AbortSignal,
): Promise<void> => {
  if (!lane.state.modelWait.has(id)) {
    lane.state.autoLoading.delete(id); // the job was cancelled or started meanwhile: nobody asked for this load
    return;
  }
  const by = lane.deps.jobs.findById(id)?.author;
  const cause: MemoryCause = actCause('auto', lane.deps.clock.now().toISOString(), by);
  try {
    await applySwitch(lane, id, signal); // the old setup leaves first: the room it held serves this load
    if (lane.state.interrupted) {
      throw PAUSED; // a pause came while the old setup left: nothing is loaded now
    }
    await lane.deps.memory.load(keys, undefined, cause, signal);
  } catch (error) {
    if (!(error instanceof AppError)) {
      lane.deps.onError(error, id);
    }
    if (isPausedError(error)) {
      // the pause took the load off (the part its node read stays held): nothing failed, so `reloadOk` stays and `resume`'s sweep asks again
    } else if (isUnknownPartError(error)) {
      failWaiting(lane, id, error); // no load can ever give it that part: waiting would hold the job for nothing
    } else if (isFixedRefusal(error)) {
      failWaiting(lane, id, error); // his fixed place does not fit: an explicit error, never a split
    } else if (isNoRoom(error)) {
      lane.state.autoRefused.add(id); // not tried again until memory changes: the room said no
    } else {
      const need = lane.state.needs.get(id);
      if (need !== undefined) {
        need.reloadOk = false; // the next load is the user's or an agent's
      }
    }
  } finally {
    lane.state.autoLoading.delete(id);
  }
};

/** Parks the queued jobs whose parts are not held (the first step of the sweep). */
const parkMissing = (lane: Lane): void => {
  for (const candidate of lane.pending.candidates()) {
    const need = lane.state.needs.get(candidate.id);
    const missing = need === undefined ? [] : missingOf(lane, need);
    if (need !== undefined && missing.length > 0) {
      park(lane, need, missing);
    }
  }
};

/** Queues again the waiting jobs whose parts are all held, once memory changed since they began to wait. */
const releaseReady = (lane: Lane): void => {
  const { state } = lane;
  for (const [id, need] of [...state.modelWait]) {
    if (missingOf(lane, need).length === 0 && state.epoch > need.wakeEpoch) {
      state.modelWait.delete(id);
      if (moveJob(lane, id, 'queued')) {
        lane.pending.add(need.candidate);
      }
    }
  }
};

/**
 * Per waiting job: one that names a part the memory has no row for fails at once, whatever the switches say (nothing could ever
 * load it); else one Load item when its missing parts are of an «Автоматично» type and it may be reloaded.
 */
const requestAutoLoads = (lane: Lane): void => {
  const { state } = lane;
  if (state.interrupted) {
    return; // a pause puts the load out: the job's own load waits for `resume`, which sweeps again
  }
  const switches = lane.deps.config.autoLoad();
  for (const [id, need] of state.modelWait) {
    const strange = missingOf(lane, need).find((part) => !lane.deps.memory.knows(part.key));
    if (strange !== undefined) {
      failWaiting(lane, id, unknownPartError(strange.key));
      continue;
    }
    const auto = missingOf(lane, need).filter((part) => isAuto(switches, part));
    const waiting = state.autoRefused.has(id) || state.autoLoading.has(id) || !need.reloadOk;
    if (auto.length > 0 && !waiting) {
      state.autoLoading.add(id);
      const keys = keysOf(auto);
      void requestItem(
        lane,
        async (signal) => {
          await autoLoad(lane, id, keys, signal);
        },
        id,
      ).catch(() => undefined); // a stop or a cancel rejects the item; the job stays where it waits
    }
  }
};

/** Takes back the automatic loads that wait for their turn: a pause starts none, and `resume`'s sweep asks for them again. */
export const takeBackAutoLoads = ({ state }: Lane): void => {
  const kept: typeof state.items = [];
  for (const item of state.items) {
    if (item.owner === undefined) {
      kept.push(item);
    } else {
      state.autoLoading.delete(item.owner);
      item.reject(new AppError('CANCELLED', 'The queue was paused before this load ran'));
    }
  }
  state.items = kept;
};

/** Keeps what each waiting job waits for current on its row. */
const refreshWaiting = (lane: Lane): void => {
  for (const [id, need] of lane.state.modelWait) {
    try {
      lane.deps.tracker.waitFor(id, waitingForOf(lane, id, need, missingOf(lane, need)));
    } catch (failure) {
      lane.deps.onError(failure, id);
    }
  }
};

/**
 * The sweep: a queued job whose parts are not held waits in `waiting_model`; a waiting job whose parts
 * are all held, after a change of memory, goes back to the queue; a waiting job whose missing parts are of an
 * «Автоматично» type gets one Load item before it. Its `waitingFor` is kept current. Runs before every pick of the drain.
 */
export const sweep = (lane: Lane): void => {
  if (lane.state.stopped) {
    return;
  }
  parkMissing(lane);
  releaseReady(lane);
  requestAutoLoads(lane);
  refreshWaiting(lane);
  publishQueue(lane);
};

/**
 * A job's switch of model, at the job's own turn on the lane: its automatic load calls it first, and a job that starts
 * with its parts already held calls it before its run, whichever comes first. The memory releases the old setup's parts no job
 * uses or needs; the engine is not stopped, the job's load follows. A failure other than a stop is reported and the job goes on:
 * a part that stayed is only memory held longer.
 */
export const applySwitch = async (lane: Lane, id: JobId, signal: AbortSignal): Promise<void> => {
  const need = lane.state.needs.get(id);
  if (need === undefined || need.parts.length === 0) {
    return;
  }
  try {
    await lane.deps.memory.switchTo(need.parts, need.candidate.model, signal);
  } catch (error) {
    if (!(error instanceof AppError)) {
      lane.deps.onError(error, id);
    }
  }
};
