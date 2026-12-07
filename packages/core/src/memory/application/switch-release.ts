import { actCause } from '../domain/causes.ts';

import type { ActContext } from './load-plan.ts';
import type { Tracked } from './part-table.ts';
import type { MemoryPartKey } from '@onart/contracts';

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
  if (old.length === 0) {
    return [];
  }
  const cause = actCause('switch', ctx.now(), request.by);
  const batch = ctx.lane.newBatch('unload');
  for (const part of old) {
    ctx.lane.enqueue(batch, { key: part.key, kind: 'release', to: 'ram', cause, offload: [] });
    ctx.table.record(part, { to: 'unloading', place: null, cause });
  }
  ctx.lane.commit(batch);
  return old.map((part) => part.key);
};
