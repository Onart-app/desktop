import { untilAborted } from '../../system/index.ts';
import { actCause } from '../domain/causes.ts';
import { llmFailureMessage } from '../domain/llm-failure.ts';
import { UNCONFIRMED_MS, boundedBest, holdLimitMs } from './lane-bounds.ts';
import { cancelItem, openItems, takeOff } from './lane-cancel.ts';
import { makeDeferred } from './lane-deferred.ts';
import { makeHeld } from './lane-held.ts';

import type { Deferred, DeferredHandlers } from './lane-deferred.ts';
import type { Held } from './lane-held.ts';
import type { LoadRequest } from './load-plan.ts';
import type { PartTable, Tracked } from './part-table.ts';
import type { Clock, LlmResidency, MemoryEngine, Timers } from './ports.ts';
import type { MemoryCause, MemoryPartKey, ModelMemory } from '@onart/contracts';

/** One act on the lane: a hold, an offload, a release, or the LLM's start, stop or park. */
export interface LaneItem {
  readonly key: MemoryPartKey;
  readonly kind: 'hold' | 'offload' | 'release' | 'llm-load' | 'llm-unload' | 'llm-park';
  /** The place a hold loads into. */
  readonly to: 'vram' | 'ram';
  readonly cause: MemoryCause;
  /** A hold: our engine parts to step to RAM first. */
  readonly offload: readonly MemoryPartKey[];
  /** A hold: the `auto` LLM is parked first, to give its VRAM. */
  readonly park: boolean;
  /** An LLM start: on the CPU (placement `ram`). */
  readonly cpu: boolean;
  /** An LLM start: the server starts afresh, a healthy one too (`llm.restart`). */
  readonly restart: boolean;
  /** A hold of a part already held (a move RAM → VRAM): giving it up leaves the part where it was, held. */
  readonly move: boolean;
  /** A release that leaves no engine part held also stops the engine process (idle step 2). */
  readonly stopsEngine: boolean;
  readonly batch: LaneBatch;
  started: boolean;
  cancelled: boolean;
  /** The cause a cancel names for the part it leaves `absent` (a pause's own); absent = the act's `cause`. */
  stoppedBy: MemoryCause | undefined;
  done: boolean;
  abort: AbortController | undefined;
}

/** The items one act queued: the lane status names the batch while one of its items runs. */
export interface LaneBatch {
  readonly kind: 'load' | 'unload' | 'offload';
  readonly items: LaneItem[];
  /** A load: the request that was asked, kept so a pause can hold the act and ask it again on resume. Absent for the rest. */
  readonly request: LoadRequest | undefined;
}

/** What an act asks for one part, before the lane gives it its batch. */
export type ItemDraft = Pick<LaneItem, 'key' | 'kind' | 'to' | 'cause' | 'offload'> & {
  readonly stopsEngine?: boolean;
  readonly park?: boolean;
  readonly cpu?: boolean;
  readonly restart?: boolean;
  readonly move?: boolean;
};

/** What the lane runs on: the engine, the LLM, the table of parts, the timers and what it tells the probe and the idle timer. */
export interface LaneDeps {
  readonly engine: MemoryEngine;
  readonly llm: LlmResidency;
  readonly table: PartTable;
  readonly clock: Clock;
  readonly timers: Timers;
  /** Stops the engine process once no engine part is held (idle step 2). The lane does not wait for it. */
  readonly stopEngine: () => Promise<void>;
  /** Called after each item: the probe reads again and the idle timer re-arms. */
  readonly afterItem: () => void;
  /** Opens the transition timer while `pending` holds (the probe reads each second until it does not). */
  readonly openTransition: (pending: () => boolean) => void;
}

/** The lane of the memory service: its acts run one at a time, in the order they were queued. */
export interface Lane {
  newBatch(kind: LaneBatch['kind'], request?: LoadRequest): LaneBatch;
  /** Queues one item of a batch: its part shows the transition it will make, at once. */
  enqueue(batch: LaneBatch, draft: ItemDraft): void;
  /** Keeps a batch that has items until its items finish. */
  commit(batch: LaneBatch): void;
  /** The batch running now, with the keys it still has (`null` when the lane is idle). */
  status(): ModelMemory['lane'];
  /**
   * Shows the absent or failed parts of a load request `waiting` while the act that asked for them waits outside this lane (for the
   * GPU lane's turn behind a running job): they are in flight, so a reading leaves them be, and `cancel` of one ends its wait and
   * calls `handlers.onCancel` with it; a pause's take-off of the user's or an agent's act calls `handlers.onHold` and keeps the
   * request for the resume (`Held`). The returned function ends the wait: call it once the act's own load has queued the
   * parts, so they never read `absent` on the way (a part it did not queue then reads `absent`, its refusal already on its row).
   */
  defer(request: LoadRequest, handlers: DeferredHandlers): () => void;
  /** True while an item of this part is queued or running, an act for it waits outside the lane (`defer`), or a pause holds an act for it. */
  inFlight(key: MemoryPartKey): boolean;
  /** True while an act for this part waits outside the lane and the lane itself holds no item of it: a load may take the part. */
  waitsOutside(key: MemoryPartKey): boolean;
  /** True while an item of this part has started and is not finished (an LLM start waiting for its lease is running). */
  running(key: MemoryPartKey): boolean;
  /** True while any item is queued or running. */
  queued(): boolean;
  /**
   * Stops the engine process when it holds no part and the lane has nothing queued (the idle-out of a bare engine); true
   * when the stop was asked. It is not awaited: the stop is a scheduler item, and this runs inside the turn it would wait for.
   */
  stopBareEngine(): boolean;
  /** Stops a queued or running load of one part; a running one is aborted (its part released); a pause's hold of it ends too. */
  cancel(key: MemoryPartKey): boolean;
  /** The engine process is gone: its queued and running items are stopped and the pause's holds of its parts end (the LLM's are not its to stop). */
  cancelEngineItems(): void;
  /**
   * A pause's take-off: every load that has not begun leaves, and so does every act still waiting for the GPU lane's turn; the helper's
   * start the runtime has is not taken off (the scheduler holds its lease: the server ends and the start runs again on resume,
   * its part reads `loading` meanwhile). The user's and the agents' acts are held for the resume (`Held`): their parts read
   * `waiting` with the act's cause. A job's automatic load, an idle step and the rest are not: their parts read `absent` with
   * `cause`. A part whose node the engine runs is left to finish and stays held (the engine is interrupted only between nodes).
   * A held part's move up is left as it is. True when anything was taken off.
   */
  takeLoadsOff(cause: MemoryCause): boolean;
  /**
   * The loads a pause took off that come back on resume (`Held`): `takeLoadsOff` fills it, `held.take()` empties it on resume, and a
   * cancel, an unload or a newer load of a part, the engine's exit and the studio's stop take the part out of it.
   */
  readonly held: Held;
  /** Resolves when every item queued so far has run. */
  drained(): Promise<void>;
}

/** The mutable state of one lane. */
export interface LaneContext {
  readonly deps: LaneDeps;
  readonly batches: LaneBatch[];
  readonly deferred: Deferred;
  /** The loads a pause took off that come back on resume. */
  readonly held: Held;
  tail: Promise<void>;
}

/** The cause a failed helper start carries (`details.failure`, read from llm.log), or `undefined`. */
const failureOfDetails = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'details' in error
    ? (error.details as { failure?: unknown } | undefined)?.failure
    : undefined;

/** A failed act as its row reports it: the error's own code (else `LOAD_FAILED`) and words, a helper's start by its cause. */
export const failureOf = (error: unknown): { readonly code: string; readonly message: string } => {
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'LOAD_FAILED';
  const message = error instanceof Error ? error.message : String(error);
  // a helper that did not start names its cause in words, as the row reads it
  return { code, message: llmFailureMessage(failureOfDetails(error), message) };
};

/** True while an item of this part is queued or running on the lane. */
const queuedFor = (ctx: Pick<LaneContext, 'batches'>, key: MemoryPartKey): boolean =>
  ctx.batches.some((batch) => batch.items.some((item) => item.key === key && !item.done));

const queuedAny = (ctx: LaneContext): boolean =>
  ctx.batches.some((batch) => batch.items.some((item) => !item.done));

/** `Lane.stopBareEngine`: the stop is asked of the supervisor, not awaited, and only when nothing is held or queued. */
const stopBare = (ctx: LaneContext): boolean => {
  if (queuedAny(ctx) || ctx.deps.table.engineHolds()) {
    return false;
  }
  void boundedBest(ctx.deps.timers, ctx.deps.stopEngine());
  return true;
};

const finishItem = (ctx: LaneContext, item: LaneItem): void => {
  item.done = true;
  item.abort = undefined;
  if (item.batch.items.every((other) => other.done)) {
    const index = ctx.batches.indexOf(item.batch);
    if (index >= 0) {
      ctx.batches.splice(index, 1);
    }
  }
};

/** Releases one engine part, best effort: the engine may not hold it any more. */
const releaseQuietly = (ctx: LaneContext, key: MemoryPartKey): Promise<void> =>
  boundedBest(ctx.deps.timers, ctx.deps.engine.release([key]));

/** Steps the named engine parts to RAM: each reads `offloading` and then `loaded` in RAM, with `cause`, whatever the engine says. */
const stepToRam = async (
  ctx: LaneContext,
  keys: readonly MemoryPartKey[],
  cause: MemoryCause,
): Promise<void> => {
  const { table, engine } = ctx.deps;
  const stepping = keys.flatMap((key) => {
    const stepped = table.get(key);
    return stepped === undefined ? [] : [stepped];
  });
  if (stepping.length === 0) {
    return;
  }
  for (const stepped of stepping) {
    table.record(stepped, { to: 'offloading', place: 'ram', cause });
  }
  try {
    await engine.offload(keys);
  } finally {
    for (const stepped of stepping) {
      table.record(stepped, { to: 'loaded', place: 'ram', cause });
    }
  }
};

/**
 * Makes the room an item asked for before it loads: our `auto` engine parts step to RAM (cause `room`, by the
 * part being loaded), and the `auto` LLM is parked. A step is best effort: the load that follows says what fits.
 */
const makeRoomFor = async (ctx: LaneContext, part: Tracked, item: LaneItem): Promise<void> => {
  const { table, clock } = ctx.deps;
  const room = actCause('room', clock.now().toISOString(), part.name);
  try {
    await stepToRam(ctx, item.offload, room);
  } catch {
    // Best effort: `stepToRam` has recorded the parts in RAM; if the engine did not move them, the next reading corrects the
    // table, and the load that follows says what fits.
  }
  const helper = table.get('llm');
  if (item.park && helper?.res.state === 'loaded') {
    await parkHelper(ctx, helper, room);
  }
};

/**
 * Parks the helper for the load that follows. Best effort: a call that runs meanwhile refuses the park (`in-use`), and the
 * helper then stays loaded where it was; the load goes on and says what fits.
 */
const parkHelper = async (ctx: LaneContext, helper: Tracked, cause: MemoryCause): Promise<void> => {
  const { table, llm, clock } = ctx.deps;
  const place = helper.res.place;
  table.record(helper, { to: 'unloading', place: null, cause });
  try {
    await llm.park();
  } catch {
    table.record(helper, { to: 'loaded', place, cause });
    return;
  }
  helper.parked = true;
  helper.lastUseMs = clock.now().getTime(); // a parked helper idles from here
  table.record(helper, { to: 'absent', place: null, cause });
};

/** What an item's call runs with: the signal that aborts it, its time limit, and the hand-over of the lane's turn (see `performLlmLoad`). */
interface Run {
  readonly signal: AbortSignal;
  /** How long the engine may stay silent on this item: the limit the lane aborts it at. */
  readonly limitMs: number;
  readonly release: () => void;
}

const performHold = async (
  ctx: LaneContext,
  part: Tracked,
  item: LaneItem,
  run: Run,
): Promise<void> => {
  await makeRoomFor(ctx, part, item);
  await ctx.deps.engine.hold([part.spec], item.to, run.signal, run.limitMs);
  if (!run.signal.aborted) {
    ctx.deps.table.record(part, { to: 'loaded', place: item.to, cause: item.cause });
  }
};

/**
 * The helper's start. Its lease may wait behind a running frame for minutes, so once the runtime has the lease the lane's
 * turn goes on (`release`): the item stays open — the part reads `loading`, a cancel reaches it — but later acts (an OOM
 * recovery's offload, a user's unload) are not held behind it. The start makes no room of its own: it is no
 * act at the GPU lane's turn, so a step of an engine part here could meet a running frame. Its lease asks the room at its own
 * turn (`MemoryService.makeRoomForLlm`).
 */
const performLlmLoad = async (
  ctx: LaneContext,
  part: Tracked,
  item: LaneItem,
  run: Run,
): Promise<void> => {
  const loading = ctx.deps.llm.load(run.signal, {
    cpu: item.cpu,
    restart: item.restart,
    author: item.cause.kind === 'agent' ? 'agent' : 'user',
  });
  run.release();
  await loading;
  part.parked = false;
  const place = (ctx.deps.llm.read()?.vramMb ?? 0) > 0 ? 'vram' : 'ram';
  ctx.deps.table.record(part, { to: 'loaded', place, cause: item.cause });
};

/** One item's engine or LLM call, and the state it leaves the part in. */
const perform = async (
  ctx: LaneContext,
  part: Tracked,
  item: LaneItem,
  run: Run,
): Promise<void> => {
  switch (item.kind) {
    case 'hold':
      return performHold(ctx, part, item, run);
    case 'offload':
      await ctx.deps.engine.offload([part.key]);
      ctx.deps.table.record(part, { to: 'loaded', place: 'ram', cause: item.cause });
      return;
    case 'release':
      await ctx.deps.engine.release([part.key]);
      ctx.deps.table.record(part, { to: 'absent', place: null, cause: item.cause });
      if (item.stopsEngine && !ctx.deps.table.engineHolds()) {
        // Not awaited: the stop is a lane item of the scheduler too, and this item runs inside the turn it would wait for.
        void boundedBest(ctx.deps.timers, ctx.deps.stopEngine());
      }
      return;
    case 'llm-load':
      return performLlmLoad(ctx, part, item, run);
    case 'llm-unload':
      await ctx.deps.llm.unload();
      part.parked = false;
      ctx.deps.table.record(part, { to: 'absent', place: null, cause: item.cause });
      return;
    case 'llm-park':
      await parkHelper(ctx, part, item.cause);
      return;
  }
};

/**
 * An aborted act (cancelled, or unconfirmed past its limit) leaves its part absent. The engine's call ends by itself (a load is
 * interrupted only between nodes) and the next item waits for it, or the engine, one prompt at a time, refuses that item; a
 * hold reads `unloading` meanwhile, and is then released, as best effort, so a load given up does not stay in VRAM. An
 * unconfirmed act fails with the note `unconfirmed`.
 */
const stopped = async (
  ctx: LaneContext,
  part: Tracked,
  item: LaneItem,
  {
    call,
    unconfirmedMs,
  }: { readonly call: Promise<void>; readonly unconfirmedMs: number | undefined },
): Promise<void> => {
  const by = item.stoppedBy ?? item.cause;
  if (item.kind === 'hold' && item.move) {
    // a move given up leaves the part held where it was
    ctx.deps.table.record(part, { to: 'loaded', place: part.res.place, cause: by });
    await boundedBest(ctx.deps.timers, call);
    return;
  }
  if (item.kind === 'hold' && part.res.state !== 'absent') {
    ctx.deps.table.record(part, { to: 'unloading', place: null, cause: by });
  }
  if (item.kind.startsWith('llm-')) {
    call.catch(() => undefined); // the helper's start ends by its own signal and is no prompt of the engine: nothing waits for it
  } else {
    await boundedBest(ctx.deps.timers, call);
  }
  if (item.kind === 'hold') {
    await releaseQuietly(ctx, part.key);
  }
  if (unconfirmedMs !== undefined) {
    ctx.deps.table.record(part, {
      to: 'failed',
      place: null,
      cause: by,
      error: {
        code: 'UNCONFIRMED',
        message: `the engine did not confirm in ${String(unconfirmedMs / 1000)} s`,
        note: 'unconfirmed',
      },
    });
  } else if (part.res.state !== 'absent') {
    ctx.deps.table.record(part, { to: 'absent', place: null, cause: by });
  }
};

/**
 * Runs one item. Its call races its own abort, so a hung engine cannot hold the lane; a failure is `failed` with its code,
 * an abort is `absent` (or `failed UNCONFIRMED` past its limit), and each item is timed from its own start.
 * `release` hands the lane's turn to the next item before the item is finished (the helper's start, see `performLlmLoad`).
 */
const execute = async (ctx: LaneContext, item: LaneItem, release: () => void): Promise<void> => {
  const part = ctx.deps.table.get(item.key);
  if (part === undefined || item.cancelled) {
    finishItem(ctx, item);
    return;
  }
  item.started = true;
  if (part.res.state === 'waiting') {
    ctx.deps.table.record(part, { to: 'loading', place: part.res.place, cause: item.cause });
  }
  const control = new AbortController();
  item.abort = control;
  let unconfirmedMs: number | undefined;
  // The helper's start is bounded by its supervisor, and its lease may wait behind a running frame for minutes: the engine's
  // limit on a hold that is never confirmed does not apply, or the part reads absent while the load goes on.
  const limitMs = item.kind === 'hold' ? holdLimitMs(part.sizeMb) : UNCONFIRMED_MS;
  const cancelLimit =
    item.kind === 'llm-load'
      ? () => undefined
      : ctx.deps.timers.after(limitMs, () => {
          unconfirmedMs = limitMs;
          control.abort();
        });
  const call = perform(ctx, part, item, { signal: control.signal, limitMs, release });
  try {
    await untilAborted(call, control.signal);
  } catch (error) {
    // A start the runtime took off (an unload, a newer start) is not a failure: whoever took it off, or the next reading,
    // says where the part is.
    if (!control.signal.aborted && failureOf(error).code !== 'CANCELLED') {
      ctx.deps.table.record(part, {
        to: 'failed',
        place: null,
        cause: item.cause,
        error: failureOf(error),
      });
    }
  }
  cancelLimit();
  if (control.signal.aborted) {
    await stopped(ctx, part, item, { call, unconfirmedMs });
  }
  finishItem(ctx, item);
  ctx.deps.afterItem();
};

/** The lane's turn of one item: it ends when the item is finished, or earlier when the item releases it. */
const runItem = (ctx: LaneContext, item: LaneItem): Promise<void> =>
  new Promise<void>((turnEnds) => {
    execute(ctx, item, turnEnds).then(turnEnds, turnEnds);
  });

/** An act's draft as an item of its batch, not begun. */
const itemOf = (batch: LaneBatch, draft: ItemDraft): LaneItem => ({
  key: draft.key,
  kind: draft.kind,
  to: draft.to,
  cause: draft.cause,
  offload: draft.offload,
  park: draft.park ?? false,
  cpu: draft.cpu ?? false,
  restart: draft.restart ?? false,
  move: draft.move ?? false,
  stopsEngine: draft.stopsEngine ?? false,
  batch,
  started: false,
  cancelled: false,
  stoppedBy: undefined,
  done: false,
  abort: undefined,
});

/** The lane over the engine and the LLM: queues, runs one item at a time, cancels, and reports what runs. */
export const makeLane = (deps: LaneDeps): Lane => {
  const batches: LaneBatch[] = [];
  const deferred = makeDeferred(deps.table, (key) => queuedFor({ batches }, key));
  const ctx: LaneContext = {
    deps,
    batches,
    deferred,
    held: makeHeld(deps.table, (key) => deferred.has(key) || queuedFor({ batches }, key)),
    tail: Promise.resolve(),
  };
  return {
    newBatch: (kind, request) => ({ kind, items: [], request }),
    enqueue: (batch, draft) => {
      const item = itemOf(batch, draft);
      batch.items.push(item);
      // One item's failure never stops the lane: the next item still runs.
      ctx.tail = ctx.tail.then(() => runItem(ctx, item)).catch(() => undefined);
      deps.openTransition(() => queuedAny(ctx));
    },
    commit: (batch) => {
      if (batch.items.length > 0) {
        ctx.batches.push(batch);
      }
    },
    status: () => {
      const active = ctx.batches.find((batch) => batch.items.some((item) => !item.done));
      if (active === undefined) {
        return null;
      }
      return {
        kind: active.kind,
        keys: active.items.filter((item) => !item.done).map((item) => item.key),
        done: active.items.filter((item) => item.done).length,
      };
    },
    defer: (request, handlers) => ctx.deferred.add(request, handlers),
    inFlight: (key) => ctx.deferred.has(key) || queuedFor(ctx, key) || ctx.held.has(key),
    waitsOutside: (key) => ctx.deferred.has(key) && !queuedFor(ctx, key),
    running: (key) =>
      ctx.batches.some((batch) =>
        batch.items.some((item) => item.key === key && item.started && !item.done),
      ),
    queued: () => queuedAny(ctx),
    stopBareEngine: () => stopBare(ctx),
    cancel: (key) => {
      // every act that still waits for the part goes too: a later press must not load what the user has just cancelled
      const waited = [ctx.deferred.cancel(key), ctx.held.drop([key])].some(Boolean);
      const item = openItems(ctx).find(
        (candidate) =>
          candidate.key === key && (candidate.kind === 'hold' || candidate.kind === 'llm-load'),
      );
      if (item === undefined) {
        return waited;
      }
      cancelItem(ctx, item);
      return true;
    },
    drained: () => ctx.tail,
    takeLoadsOff: (cause) => takeOff(ctx, cause),
    held: ctx.held,
    cancelEngineItems: () => {
      ctx.held.forget((key) => key !== 'llm'); // the exit's own records leave their parts `absent`
      for (const item of openItems(ctx)) {
        if (!item.kind.startsWith('llm-')) {
          cancelItem(ctx, item);
        }
      }
    },
  };
};
