/**
 * A bounded ring of numbered entries that long-pollers can wait on: the shell events
 * and the page's console. Every entry gets `seq` (1, 2, 3 ...) and `ts` (epoch milliseconds).
 */

/** An entry as the ring keeps it. */
export type Stamped<T> = T & { readonly seq: number; readonly ts: number };

/** What `since` answers. */
export interface RingSlice<T> {
  /** The newest sequence number the ring has seen (0: nothing yet). */
  readonly seq: number;
  /** True when entries between `since` and the oldest one kept have fallen off the ring. */
  readonly gap: boolean;
  readonly items: readonly Stamped<T>[];
}

/** The longest a `since` call may wait for a new entry. */
const MAX_WAIT_MS = 30_000;

/** A ring of at most `cap` entries. */
export interface Ring<T> {
  /** Adds an entry and wakes the waiters; answers its sequence number. */
  push(item: T): number;
  /** Everything newer than `since`; with `waitMs` and nothing newer it waits for the next push. */
  since(since: number, waitMs?: number): Promise<RingSlice<T>>;
  /** The newest sequence number so far (0: nothing yet). */
  last(): number;
  /** Forgets every entry kept; the sequence goes on, so a poller's `since` stays valid. */
  clear(): void;
  /** Wakes every waiter at once (the server is going down). */
  dispose(): void;
}

/** A fresh ring; `now` is the clock for `ts`. */
export const createRing = <T extends object>(
  cap: number,
  now: () => number = Date.now,
): Ring<T> => {
  let items: Stamped<T>[] = [];
  let seq = 0;
  const waiters = new Set<() => void>();

  const slice = (since: number): RingSlice<T> => {
    const oldest = items[0];
    return {
      seq,
      gap: oldest !== undefined && oldest.seq > since + 1,
      items: items.filter((entry) => entry.seq > since),
    };
  };

  const waitForPush = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waiters.add(done);
    });

  return {
    push: (item) => {
      seq += 1;
      items.push({ ...item, seq, ts: now() });
      if (items.length > cap) items = items.slice(items.length - cap);
      for (const wake of [...waiters]) wake();
      return seq;
    },
    since: async (since, waitMs = 0) => {
      const current = slice(since);
      if (current.items.length > 0 || waitMs <= 0) return current;
      await waitForPush(Math.min(waitMs, MAX_WAIT_MS));
      return slice(since);
    },
    last: () => seq,
    clear: () => {
      items = [];
    },
    dispose: () => {
      for (const wake of [...waiters]) wake();
    },
  };
};
