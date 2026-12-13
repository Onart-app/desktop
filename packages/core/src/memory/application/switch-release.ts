import { canUnload } from '@onart/contracts';

import { actCause } from '../domain/causes.ts';

import type { ActContext } from './load-plan.ts';
import type { Tracked } from './part-table.ts';
import type { GpuTurn } from './ports.ts';
import type { MemoryCause, MemoryPartKey } from '@onart/contracts';

/** A job's switch: the keys of the parts its graph uses, and the name of the model it runs (the cause's `by`). */
export interface SwitchRequest {
  readonly keys: readonly MemoryPartKey[];
  readonly by: string;
}

/**
 * Whether `part` is the old setup of the job whose parts are `used`: it serves models and none of them is a model the job's
 * parts serve (the old diffusion files, encoder, VAE), or it serves none (a procedure's helper) and has the role of a part the
 * job uses that serves none either, under another key (the former pick).
 */
const isOldSetup = (part: Tracked, used: readonly Tracked[]): boolean => {
  if (part.models.length > 0) {
    const models = new Set(used.flatMap((one) => one.models));
    return models.size > 0 && part.models.every((model) => !models.has(model));
  }
  return used.some((one) => one.models.length === 0 && one.role === part.role);
};

/**
 * A job's switch of model: the held parts that served only the setup before it leave memory (cause `switch`, `by` the
 * job's model), at the job's own turn on the GPU lane and before its parts load, so the room they held serves the load.
 * A part leaves only while its type's «Автоматично» is on (the switch that brings parts in also takes the old ones out), wherever
 * it is placed. Never a part the job uses, a part a running, queued or waiting job needs (`needed` holds the running job's too,
 * so a stale `use` mark decides nothing), a part the lane moves, the helper, or a part the engine holds that is not ours (those
 * are no rows). Queues the releases and returns their keys; no engine stop is asked, the job's load follows.
 */
export const planSwitchRelease = (ctx: ActContext, request: SwitchRequest): MemoryPartKey[] => {
  const used = request.keys.flatMap((key) => ctx.table.get(key) ?? []);
  const needed = ctx.needed();
  const old = ctx.table
    .all()
    .filter(
      (part) =>
        part.role !== 'llm' &&
        part.res.state === 'loaded' &&
        !request.keys.includes(part.key) &&
        !needed.has(part.key) &&
        !ctx.lane.inFlight(part.key) &&
        ctx.table.autoOf(part) &&
        isOldSetup(part, used),
    );
  if (old.length > 0) {
    releaseAll(ctx, old, actCause('switch', ctx.now(), request.by));
  }
  return old.map((part) => part.key);
};

/** Queues the release of `parts` out of memory as one batch, each written with `cause`. */
const releaseAll = (ctx: ActContext, parts: readonly Tracked[], cause: MemoryCause): void => {
  const batch = ctx.lane.newBatch('unload');
  for (const part of parts) {
    ctx.lane.enqueue(batch, { key: part.key, kind: 'release', to: 'ram', cause, offload: [] });
    ctx.table.record(part, { to: 'unloading', place: null, cause });
  }
  ctx.lane.commit(batch);
};

/**
 * Whether `part` is the old hold of a text encoder whose place switched: the chosen `head` may compute on the processor, and `part` is
 * its file of the same role and models under its key on the other device, no longer chosen.
 */
const isOldPlaceOf = (part: Tracked, head: Tracked): boolean =>
  head.chosen &&
  head.cpuAllowed &&
  !part.chosen &&
  part.key !== head.key &&
  part.partOf === undefined &&
  head.file !== undefined &&
  part.file === head.file &&
  part.role === head.role &&
  part.models.some((model) => head.models.includes(model));

/** The old holds a place switch left that may leave now: held, idle, no job needs them, nothing in flight for them. */
const oldPlacesFree = (ctx: ActContext): Tracked[] => {
  const all = ctx.table.all();
  const needed = ctx.needed();
  return all.filter(
    (part) =>
      part.res.state === 'loaded' &&
      canUnload({ state: part.res.state, use: part.use }).ok &&
      !needed.has(part.key) &&
      !ctx.lane.inFlight(part.key) &&
      all.some((head) => isOldPlaceOf(part, head)),
  );
};

/**
 * A text encoder's switch of place (the card or the processor) gives it another key, and the engine would hold its file under both: the
 * old key's hold leaves memory at the GPU lane's next turn (cause `settings`), so a job never runs beside it and the one it uses keeps it
 * until it is done. The returned function is called at each choice and change of demand; it asks for a turn only while such a hold is
 * free to leave, one at a time, and judges again at the turn. A file the job of the new place loads is the same file, so the switch
 * acts whatever the «Автоматично» switch says; nothing loads.
 */
export const makeOldPlaceRelease = (ctx: ActContext, turn: GpuTurn): (() => void) => {
  let asked = false;
  return () => {
    if (asked || oldPlacesFree(ctx).length === 0) {
      return;
    }
    asked = true;
    void turn
      .run(() => {
        asked = false;
        const old = oldPlacesFree(ctx);
        if (old.length > 0) {
          releaseAll(ctx, old, actCause('settings', ctx.now()));
        }
        return Promise.resolve({ answer: undefined, settled: ctx.lane.drained() });
      })
      .catch(() => {
        asked = false; // CANCELLED at the studio's stop: the hold stays, the next choice asks again
      });
  };
};
