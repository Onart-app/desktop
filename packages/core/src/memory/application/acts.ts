import { canUnload } from '@onart/contracts';

import { actCause } from '../domain/causes.ts';
import { unknownPartError } from '../domain/unknown-part.ts';
import { planLoadParts } from './load-plan.ts';

import type { LaneBatch } from './lane.ts';
import type { ActContext, LoadRequest, Refusal } from './load-plan.ts';
import type { Tracked } from './part-table.ts';
import type { MemoryActResult, MemoryCause, MemoryPartKey } from '@onart/contracts';

export type { ActContext, LoadRequest } from './load-plan.ts';

/** An unload: the keys, `ram` = «Перемістити в RAM» (a step out of VRAM), `none` = out of memory, and the cause. */
export interface UnloadRequest {
  readonly keys: readonly MemoryPartKey[];
  readonly to: 'ram' | 'none';
  readonly cause: MemoryCause;
}

const partOf = (ctx: ActContext, key: MemoryPartKey): Tracked => {
  const part = ctx.table.get(key);
  if (part === undefined) {
    throw unknownPartError(key);
  }
  return part;
};

/** Judges and queues a load: see `load-plan.ts`. */
export const planLoad = (ctx: ActContext, request: LoadRequest): MemoryActResult =>
  planLoadParts(ctx, request, (key) => partOf(ctx, key));

/** Queues an unload: a part in use or busy is refused; the rest step to RAM or leave memory. */
export const planUnload = (ctx: ActContext, request: UnloadRequest): MemoryActResult => {
  const parts = request.keys.map((key) => partOf(ctx, key));
  const batch = ctx.lane.newBatch(request.to === 'none' ? 'unload' : 'offload');
  const started: MemoryPartKey[] = [];
  const refused: Refusal[] = [];
  for (const part of parts) {
    const verdict = canUnload({ state: part.res.state, use: part.use });
    if (!verdict.ok) {
      const message =
        verdict.reason === 'in-use' ? `${part.name} is in use` : `${part.name} is busy`;
      refused.push({ key: part.key, code: 'IN_USE', message });
      continue;
    }
    // a parked helper is absent but still waits to come back: an explicit unload ends that
    const parked = part.role === 'llm' && part.parked;
    if ((part.res.state === 'absent' || part.res.state === 'failed') && !parked) {
      continue;
    }
    if (!queueUnloadOne(ctx, part, request, batch)) {
      continue;
    }
    started.push(part.key);
  }
  ctx.lane.commit(batch);
  return { started, refused };
};

/** How one part leaves VRAM or memory: `ram` = a step out of VRAM, `none` = out of memory; `stopsEngine` as the lane reads it. */
export interface UnloadStep {
  readonly to: UnloadRequest['to'];
  readonly cause: MemoryCause;
  /** The release stops the engine when it leaves nothing held (the idle step). */
  readonly stopsEngine?: boolean;
}

/** Queues one unload item of an idle or stoppable part; `false` when nothing needs doing (already in RAM). */
const queueUnloadOne = (
  ctx: Pick<ActContext, 'lane' | 'table'>,
  part: Tracked,
  step: UnloadStep,
  batch: LaneBatch,
): boolean => {
  const { cause } = step;
  const item = { key: part.key, to: 'ram', cause, offload: [] } as const;
  if (part.role === 'llm') {
    ctx.lane.enqueue(batch, { ...item, kind: 'llm-unload' });
    ctx.table.record(part, { to: 'unloading', place: null, cause });
  } else if (step.to === 'ram') {
    if (part.res.place === 'ram') {
      return false;
    }
    ctx.lane.enqueue(batch, { ...item, kind: 'offload' });
    ctx.table.record(part, { to: 'offloading', place: 'ram', cause });
  } else {
    ctx.lane.enqueue(batch, { ...item, kind: 'release', stopsEngine: step.stopsEngine === true });
    ctx.table.record(part, { to: 'unloading', place: null, cause });
  }
  return true;
};

/** Queues and commits one part's unload as a batch of its own: the idle timer's step. */
export const unloadPart = (
  ctx: Pick<ActContext, 'lane' | 'table'>,
  part: Tracked,
  step: UnloadStep,
): void => {
  const batch = ctx.lane.newBatch(step.to === 'none' ? 'unload' : 'offload');
  queueUnloadOne(ctx, part, step, batch);
  ctx.lane.commit(batch);
};

/**
 * The engine process is gone: every engine part leaves memory with cause `engine-exit`, `by` its kind. The alert
 * row is set first (when a job needs a lost part), so the events of the exit already carry it. After a crash or a CUDA
 * error an act still waiting for its turn goes too, so nothing comes back by itself. A stop is no loss: an act
 * asked during it waits on and starts the engine afresh at its turn, its parts still reading `waiting`.
 */
export const engineExit = (ctx: ActContext, by: 'cuda' | 'crash' | 'stop', at: string): void => {
  ctx.lane.cancelEngineItems();
  const waitsOn = (part: Tracked): boolean =>
    by === 'stop' && part.res.state === 'waiting' && ctx.lane.waitsOutside(part.key);
  const lost = ctx.table
    .all()
    .filter((part) => part.role !== 'llm' && part.res.state !== 'absent' && !waitsOn(part));
  ctx.table.markExit(
    by,
    at,
    lost.map((part) => part.key),
  );
  for (const part of lost) {
    ctx.table.record(part, { to: 'absent', place: null, cause: actCause('engine-exit', at, by) });
    if (by !== 'stop') {
      ctx.lane.cancel(part.key); // `cancelEngineItems` took the lane's items: only an act waiting outside is left to end
    }
  }
};
