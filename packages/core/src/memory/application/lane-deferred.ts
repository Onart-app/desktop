import { comesBack, showWaiting } from './lane-held.ts';

import type { LoadRequest } from './load-plan.ts';
import type { PartTable } from './part-table.ts';
import type { MemoryCause, MemoryPartKey } from '@onart/contracts';

/** What an act waiting outside the lane does when it is taken off: a cancel names the part, a pause's hold the whole act. */
export interface DeferredHandlers {
  /** A cancel (or a pause's take-off of an act that does not come back) ended the wait for this part; the others go on. */
  readonly onCancel: (key: MemoryPartKey) => void;
  /** A pause holds the act for the resume: its wait for the GPU lane's turn is over, its parts read `waiting` on. */
  readonly onHold: () => void;
  /**
   * True once the act's GPU turn has begun (it reads the GPU and queues): a pause does not hold it, its load does
   * (`holdOvertaken`), so a pause and a resume inside that reading never run it twice.
   */
  readonly begun: () => boolean;
}

/** The acts waiting outside the lane for their parts (`Lane.defer`): who waits for which part, and how to cancel each. */
export interface Deferred {
  /**
   * Shows each absent or failed part of the request `waiting` and registers the handlers: `onCancel` is called with the part a
   * cancel names (that part stops waiting, the others go on). The returned function ends the wait of all of them.
   */
  add(request: LoadRequest, handlers: DeferredHandlers): () => void;
  /** True while an act waits for this part. */
  has(key: MemoryPartKey): boolean;
  /**
   * Ends the wait of every act for this part and calls its cancel; false when none waits. The part reads `absent` with `cause`
   * (a pause names its own), else with the cause the act waited under.
   */
  cancel(key: MemoryPartKey, cause?: MemoryCause): boolean;
  /**
   * A pause's take-off of every act that waits: the user's and the agents' are held (`held`, in the order they were asked, with
   * the parts still awaited; their parts keep reading `waiting`), the others end as a cancel does, `absent` with `cause`.
   * `taken` is false when none waited.
   */
  takeOff(cause: MemoryCause): { readonly held: LoadRequest[]; readonly taken: boolean };
}

/** One act waiting outside the lane: its request, the parts it still waits for, and what ends it. */
interface Wait extends DeferredHandlers {
  readonly request: LoadRequest;
  readonly live: Set<MemoryPartKey>;
}

/** Builds the registry over the table; `queuedFor` tells whether the lane holds an item of a part (then the part is not ours to reset). */
export const makeDeferred = (
  table: PartTable,
  queuedFor: (key: MemoryPartKey) => boolean,
): Deferred => {
  const waits = new Set<Wait>();
  const waitingFor = (key: MemoryPartKey): Wait[] =>
    [...waits].filter((wait) => wait.live.has(key));
  /** Ends one act's wait for one part; the part reads `absent` once no act waits for it, unless `quiet` (a hold keeps it `waiting`). */
  const end = (wait: Wait, key: MemoryPartKey, by?: MemoryCause, quiet = false): void => {
    if (!wait.live.delete(key)) {
      return; // a cancel of this part ended its wait already
    }
    if (wait.live.size === 0) {
      waits.delete(wait);
    }
    if (quiet || waitingFor(key).length > 0) {
      return; // another act still waits for this part: it reads `waiting` until the last one ends
    }
    const now = table.get(key);
    if (now?.res.state === 'waiting' && !queuedFor(key)) {
      table.record(now, { to: 'absent', place: null, cause: by ?? wait.request.cause });
    }
  };
  const cancel = (key: MemoryPartKey, cause?: MemoryCause): boolean => {
    const here = waitingFor(key);
    for (const wait of here) {
      end(wait, key, cause);
      wait.onCancel(key);
    }
    return here.length > 0;
  };
  return {
    add: (request, handlers) => {
      const wait: Wait = { ...handlers, request, live: new Set(request.keys) };
      waits.add(wait);
      for (const key of wait.live) {
        showWaiting(table, key, request.cause);
      }
      return () => {
        for (const key of [...wait.live]) {
          end(wait, key);
        }
      };
    },
    has: (key) => waitingFor(key).length > 0,
    cancel,
    takeOff: (cause) => {
      const held: LoadRequest[] = [];
      const ending = [...waits];
      for (const wait of ending) {
        const keys = [...wait.live];
        if (comesBack(wait.request.cause) && wait.begun()) {
          continue; // its turn has begun: its own load sees the pause (`holdOvertaken`) and the wait ends when it has queued
        }
        if (comesBack(wait.request.cause)) {
          held.push({ ...wait.request, keys });
          for (const key of keys) {
            end(wait, key, undefined, true);
          }
          wait.onHold();
        } else {
          for (const key of keys) {
            end(wait, key, cause);
            wait.onCancel(key);
          }
        }
      }
      return { held, taken: ending.length > 0 };
    },
  };
};
