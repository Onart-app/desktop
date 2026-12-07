import { AppError } from '@onart/contracts';

import { isPauseAbort } from '../../queue/index.ts';
import { judgeRoom, keyOf, needOf, NO_VRAM, refusal, resolveDesired } from './llm-desired.ts';
import { publish } from './llm-status.ts';

import type { Desired } from './llm-desired.ts';
import type { LoadLease, Context } from './llm-runtime-context.ts';
import type { LlmLeaseNeed, LlmLoadOptions } from './llm-runtime-types.ts';
import type { LlmTask } from '@onart/contracts';

// The `load` lease of the studio's server: the look at the settings, the turn that brings the server to
// the target, and the queue that merges changes landing while a lease waits. A separate module so the runtime stays
// within the file-size rule.

/** The longest label an LLM task carries. */
const LABEL_MAX = 60;

/** The queue row's label for a desired state: the model's name, nothing for an external or refused target. */
const labelOf = (desired: Desired): string =>
  desired.kind === 'studio' ? desired.resolved.installed.name.slice(0, LABEL_MAX) : '';

/** Reads the settings and the disk again, and remembers `no-model` / `no-engine` for the sync status. */
export const look = async (ctx: Context): Promise<Desired> => {
  const desired = await resolveDesired(ctx.deps, ctx.forceCpu);
  ctx.staticState =
    desired.kind === 'no-model' || desired.kind === 'no-engine' ? desired.kind : undefined;
  return desired;
};

/** The studio's server already runs what `desired` names, and no restart is asked: nothing to load, no room to make. */
const alreadyRunning = (ctx: Context, desired: Desired, force: boolean): boolean =>
  !force &&
  desired.kind === 'studio' &&
  ctx.knownKey === keyOf(desired) &&
  ctx.supervisor.status().state === 'ready';

/** The `CANCELLED` a load ends with when it was taken off (its caller's promise rejects with it; nothing is reported). */
const cancelled = (): AppError => new AppError('CANCELLED', 'The model load was cancelled');

/**
 * Each runtime's `load` leases a pause holds (`GpuLeaseOptions.onHeld`): they wait for `resume`, so a newer start replaces them
 * instead of widening them, and a cancel or an unload takes them all off, also one that `ctx.load` no longer names (a restart
 * asked while it ran).
 */
const heldByPause = new WeakMap<Context, Set<LoadLease>>();

/** A pause holds the lease (`true`) or `resume` releases it: while held, a newer request never merges into it. */
const hearHold = (ctx: Context, load: LoadLease, held: boolean): void => {
  const leases = heldByPause.get(ctx) ?? new Set<LoadLease>();
  heldByPause.set(ctx, leases);
  if (held) {
    leases.add(load);
  } else {
    leases.delete(load);
  }
  load.turned = held;
};

/**
 * Takes off every start a pause holds (a cancel, an unload, a newer start): its lease leaves the queue with `CANCELLED` and
 * `resume` never runs it. True when one was held.
 */
export const dropHeldLoads = (ctx: Context): boolean => {
  const leases = heldByPause.get(ctx);
  if (leases === undefined || leases.size === 0) {
    return false;
  }
  for (const load of leases) {
    load.abort.abort();
  }
  leases.clear();
  return true;
};

/** The work of a `load` lease, once the GPU lane is free: bring the server to what its turn read from the settings. */
const runLoad = async (ctx: Context, signal: AbortSignal, load: LoadLease): Promise<void> => {
  if (ctx.load === load) {
    ctx.load = undefined;
  }
  ctx.loading = load;
  if (load.abort.signal.aborted) {
    throw cancelled();
  }
  const stop = AbortSignal.any([signal, load.abort.signal]);
  const desired = load.desired ?? (await look(ctx));
  publish(ctx);
  switch (desired.kind) {
    case 'external':
      await ctx.supervisor.stop();
      return;
    case 'no-model':
    case 'no-engine':
      await ctx.supervisor.stop();
      throw refusal(desired.kind);
    case 'studio':
      await bringUpEndingPark(ctx, desired, load, stop);
  }
};

/**
 * `runLoad` as a queued lease's task. A pause that aborts the start ends its server (the supervisor does) and the lease waits for
 * `resume`: it stands again as the queued lease, so a cancel, an unload or a newer start still finds it, and its rerun reads its need
 * at its turn again. Any other end goes to the caller.
 */
const runLeasedLoad = async (ctx: Context, signal: AbortSignal, load: LoadLease): Promise<void> => {
  try {
    await runLoad(ctx, signal, load);
  } catch (error) {
    if (isPauseAbort(signal) && !load.abort.signal.aborted) {
      if (ctx.loading === load) {
        ctx.loading = undefined;
      }
      ctx.load ??= load;
      publish(ctx);
    }
    throw error;
  }
};

/**
 * The target of a start once the room is judged: a GPU start asks for its room; at «Авто», which is never refused for VRAM, no room
 * means the processor. Any other place keeps its refusal.
 */
const targetAfterRoom = async (
  ctx: Context,
  desired: Extract<Desired, { kind: 'studio' }>,
  force: boolean,
): Promise<Extract<Desired, { kind: 'studio' }>> => {
  if (desired.target.device !== 'gpu') {
    return desired;
  }
  try {
    await judgeRoom(ctx.deps.checkRoom, desired, ctx.supervisor, force);
    return desired;
  } catch (error) {
    const noRoom = error instanceof AppError && error.code === 'GPU_BUSY';
    if (!noRoom || ctx.deps.place?.() !== 'auto') {
      throw error;
    }
  }
  ctx.forceCpu = true;
  return { ...desired, target: { ...desired.target, device: 'cpu' } };
};

/**
 * `bringUp` for a load: it ends the park, but a start that was taken off (a pause) while the server stays stopped
 * leaves the helper parked, so the call that comes back after still starts it.
 */
const bringUpEndingPark = async (
  ctx: Context,
  chosen: Extract<Desired, { kind: 'studio' }>,
  load: LoadLease,
  stop: AbortSignal,
): Promise<void> => {
  const wasParked = ctx.parked;
  ctx.parked = false;
  try {
    await bringUp(ctx, chosen, load, stop);
  } catch (error) {
    if (wasParked && stop.aborted && ctx.supervisor.status().state === 'stopped') {
      ctx.parked = true;
    }
    throw error;
  }
};

/** The studio's server: judges the room of a GPU load that starts it, then brings it to the target. */
const bringUp = async (
  ctx: Context,
  chosen: Extract<Desired, { kind: 'studio' }>,
  load: LoadLease,
  stop: AbortSignal,
): Promise<void> => {
  let desired = chosen;
  if (!alreadyRunning(ctx, chosen, load.force)) {
    // the server it replaces still holds its VRAM: it ends first (stop the old, load the chosen), so the room is judged
    // on what is free without it
    await ctx.supervisor.stop();
    desired = await targetAfterRoom(ctx, chosen, load.force);
  }
  await ctx.supervisor.ensure(desired.target, stop, { restart: load.force });
  ctx.knownKey = keyOf(desired);
  ctx.knownTarget = desired.target;
  // the settings may have moved on while the start ran: the server is then stale, as a change during a running one is
  ctx.stale = keyOf(await resolveDesired(ctx.deps, ctx.forceCpu)) !== ctx.knownKey;
  publish(ctx);
};

/**
 * Brings the server to what the settings name inside a lease that already holds the lane (a call's own): the
 * same turn as a `load` lease, without queueing one. It runs where the helper's chosen place says: the switch says whether a call
 * starts it, never where. Its refusal is the caller's.
 */
export const startInLease = async (ctx: Context, signal: AbortSignal): Promise<void> => {
  ctx.forceCpu = ctx.deps.place?.() === 'ram';
  const load: LoadLease = {
    id: ctx.deps.ids.next('llmTask'),
    force: false,
    turned: true,
    desired: undefined,
    abort: new AbortController(),
    done: Promise.resolve(),
  };
  try {
    await runLoad(ctx, signal, load);
  } finally {
    if (ctx.loading === load) {
      ctx.loading = undefined;
    }
    publish(ctx);
  }
};

/** A refused or failed start is a state of the server, not a bug; anything else is. */
const hearLoadError = (ctx: Context, error: unknown): void => {
  const expected =
    error instanceof AppError &&
    (error.code === 'LLM_UNAVAILABLE' || error.code === 'CANCELLED' || error.code === 'GPU_BUSY');
  if (!expected) {
    ctx.deps.onError?.(error);
  }
};

/**
 * What a `load` lease asks of the GPU lane at its turn, read from the settings then (not when it was queued): the
 * newest model's memory estimate and name. An external or refused target only stops our server: nothing to wait for.
 */
const needAtTurn = async (
  ctx: Context,
  load: LoadLease,
): Promise<LlmLeaseNeed & { label: string }> => {
  load.turned = true;
  const desired = await look(ctx);
  load.desired = desired;
  const need =
    desired.kind === 'studio' && !alreadyRunning(ctx, desired, load.force)
      ? needOf(desired, ctx.supervisor, load.force)
      : NO_VRAM;
  return { ...need, label: labelOf(desired) };
};

/**
 * Widens the waiting lease with a newer change: it restarts when asked to, and the model it will start is named in the
 * status and on the queue row at once. False when its turn began meanwhile (also during the look), so the change needs a
 * lease of its own and the waiting one is left as the turn read it: a restart is never asked of two leases.
 */
const mergeIntoWaiting = async (
  ctx: Context,
  waiting: LoadLease,
  force: boolean,
): Promise<boolean> => {
  const desired = await look(ctx);
  if (ctx.load !== waiting || waiting.turned) {
    return false; // the turn began during the look: the restart is a lease of its own, not also this one's `force`
  }
  waiting.force ||= force; // only here, with no await left before the turn could read it
  ctx.wantedModel = desired.kind === 'studio' ? desired.target.id : undefined;
  ctx.deps.relabel(waiting.id, labelOf(desired));
  publish(ctx);
  return true;
};

/**
 * Queues one `load` lease and returns it; while one waits, a newer request only widens it (the lease reads the settings
 * at its turn, so it makes room for, and starts, the newest model and the row names it).
 */
export const enqueueLoad = async (
  ctx: Context,
  author: LlmTask['author'],
  force: boolean,
  options: LlmLoadOptions = {},
): Promise<LoadLease> => {
  const askedAt = ctx.deps.clock.now().getTime(); // before the look: a pause that lands during it holds the start all the same
  if (options.cpu !== undefined) {
    ctx.forceCpu = options.cpu; // read by the look below and at the lease's turn: a device change restarts the server
  }
  dropHeldLoads(ctx); // a newer start takes the ones a pause holds off: they are not run again on resume
  const waiting = ctx.load;
  if (waiting !== undefined && !waiting.turned && (await mergeIntoWaiting(ctx, waiting, force))) {
    return waiting;
  }
  const load: LoadLease = {
    id: ctx.deps.ids.next('llmTask'),
    force,
    turned: false,
    desired: undefined,
    abort: new AbortController(),
    done: Promise.resolve(),
  };
  ctx.load = load;
  let desired: Desired;
  try {
    desired = await look(ctx);
  } catch (error) {
    if (ctx.load === load) {
      ctx.load = undefined; // a look that failed must not leave later requests merging into a lease that was never queued
    }
    throw error;
  }
  ctx.wantedModel = desired.kind === 'studio' ? desired.target.id : undefined;
  publish(ctx);
  const raw = ctx.deps.lease((signal) => runLeasedLoad(ctx, signal, load), {
    lease: { id: load.id, kind: 'load', label: labelOf(desired), author },
    need: () => needAtTurn(ctx, load),
    askedAt,
    onHeld: (held) => {
      hearHold(ctx, load, held);
    },
    signal: load.abort.signal, // a cancelled waiting load leaves the GPU queue at once, not at its turn
  });
  load.done = raw;
  const work = raw
    .then(
      () => undefined,
      (error: unknown) => {
        hearLoadError(ctx, error);
      },
    )
    .finally(() => {
      heldByPause.get(ctx)?.delete(load); // a lease that ended is held no more
      if (ctx.load === load) {
        ctx.load = undefined; // also when the lease was dropped before its turn (the studio stopping)
      }
      if (ctx.loading === load) {
        ctx.loading = undefined;
      }
      ctx.pending.delete(work);
      publish(ctx);
    });
  ctx.pending.add(work);
  return load;
};
