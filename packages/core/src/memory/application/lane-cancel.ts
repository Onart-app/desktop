import { comesBack } from './lane-held.ts';

import type { LaneContext, LaneItem } from './lane.ts';
import type { LoadRequest } from './load-plan.ts';
import type { MemoryCause, MemoryPartKey } from '@onart/contracts';

/** The items of the open batches that are neither done nor cancelled. */
export const openItems = (ctx: LaneContext): LaneItem[] =>
  ctx.batches.flatMap((batch) => batch.items).filter((item) => !item.done && !item.cancelled);

/**
 * Stops an item: a queued one leaves its part absent now (a held part's move up is left held), a running one is aborted and
 * cleans up itself. `cause` is the one the part is left with, else the act's own. With `keep` the part is not left absent: a
 * pause holds its act for the resume, so the part reads `waiting` with the act's cause.
 */
export const cancelItem = (
  ctx: LaneContext,
  item: LaneItem,
  cause?: MemoryCause,
  keep = false,
): void => {
  item.cancelled = true;
  item.stoppedBy = cause;
  if (item.started) {
    item.abort?.abort();
    return;
  }
  const part = ctx.deps.table.get(item.key);
  if (part !== undefined && part.res.state !== 'absent' && !item.move) {
    ctx.deps.table.record(
      part,
      keep
        ? { to: 'waiting', place: part.res.place, cause: item.cause }
        : { to: 'absent', place: null, cause: cause ?? item.cause },
    );
  }
};

/**
 * An item a pause takes: an engine part's hold that has not begun (one that has is in its node and finishes, and so does a move up
 * of a held part), or a helper's start the runtime does not have yet (one it has is held by the scheduler: it ends the server and
 * runs again on resume, its item keeps waiting for it).
 */
const takenByPause = (item: LaneItem): boolean =>
  !item.started && (item.kind === 'llm-load' || (item.kind === 'hold' && !item.move));

/** `Lane.takeLoadsOff`: see there. */
export const takeOff = (ctx: LaneContext, cause: MemoryCause): boolean => {
  ctx.held.begin();
  let taken = false;
  const back: LoadRequest[] = []; // the list puts them in the order they were asked (`Held.add`)
  for (const batch of ctx.batches) {
    const lost: MemoryPartKey[] = [];
    for (const item of batch.items.filter(
      (one) => !one.done && !one.cancelled && takenByPause(one),
    )) {
      const keep = batch.request !== undefined && comesBack(item.cause);
      cancelItem(ctx, item, cause, keep);
      if (keep) {
        lost.push(item.key);
      }
      taken = true;
    }
    if (batch.request !== undefined && lost.length > 0) {
      back.push({ ...batch.request, keys: lost });
    }
  }
  const waiting = ctx.deferred.takeOff(cause);
  ctx.held.add([...back, ...waiting.held]);
  return taken || waiting.taken;
};
