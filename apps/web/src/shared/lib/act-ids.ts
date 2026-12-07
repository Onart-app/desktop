import { HISTORY_DEPTH } from '@onart/contracts';

/**
 * The old → new id map of the action history: a saved profile or text that is saved again (a delete's undo, a save's redo)
 * gets a new id from the studio, but the rows made before it hold the old one in their closures. They read {@link liveId} when they
 * flip, so a row of an update still finds its profile after the delete before it was undone. The map is bounded like the history.
 */
const moved = new Map<string, string>();

/** The ids the map keeps: two for each row the deepest journal holds. */
const MAX_MOVED = HISTORY_DEPTH.max * 2;

/** The id `id` stands for now: follows every re-save of it, `id` itself when it was never saved again. */
export function liveId<T extends string>(id: T): T {
  let now: string = id;
  for (let hops = 0; hops < MAX_MOVED; hops += 1) {
    const next = moved.get(now);
    if (next === undefined) {
      return now as T;
    }
    now = next;
  }
  return now as T;
}

/** Notes that the thing `original` (or whatever it became) was saved again as `next`: every closure that reads {@link liveId}`(original)` meets `next`. */
export function replaceId<T extends string>(original: T, next: T): void {
  const current = liveId(original);
  if (current === next) {
    return;
  }
  moved.set(current, next);
  while (moved.size > MAX_MOVED) {
    const oldest = moved.keys().next();
    if (oldest.done === true) {
      break;
    }
    moved.delete(oldest.value);
  }
}
