import type { Clock } from '@onart/core';

/** How a client address is slowed down after wrong passwords. */
export interface UnlockLimits {
  /** Wrong tries a client gets before it is made to wait. */
  freeTries: number;
  /** The first wait, in ms; it doubles with every further wrong try. */
  baseWaitMs: number;
  /** The longest wait, in ms. */
  maxWaitMs: number;
  /** A client quiet for this long, in ms, is forgotten. */
  forgetAfterMs: number;
  /** The most clients remembered at once. */
  maxClients: number;
}

/** Five tries, then 10 s, 20 s, 40 s … up to 15 minutes; a client is forgotten after an hour of quiet. */
export const DEFAULT_UNLOCK_LIMITS: UnlockLimits = {
  freeTries: 5,
  baseWaitMs: 10_000,
  maxWaitMs: 15 * 60 * 1000,
  forgetAfterMs: 60 * 60 * 1000,
  maxClients: 500,
};

/** The limiter of the unlock call, one count per client key (its address). */
export interface UnlockLimiter {
  /** Milliseconds `key` must still wait before a try is looked at; 0 when it may try. */
  waitMs: (key: string) => number;
  /** A wrong password from `key`; returns the wait it earned, in ms (0 within the free tries). */
  failed: (key: string) => number;
  /** A right password from `key`: its count is forgotten. */
  succeeded: (key: string) => void;
}

interface Entry {
  fails: number;
  until: number;
  last: number;
}

/**
 * Per-client rate limit for the unlock call: `freeTries` wrong passwords, then a wait that doubles with each
 * further wrong one. During a wait a try is refused unjudged and does not lengthen it, so hammering costs the guesser, not
 * the user. A right password clears the count. State is in memory: a studio restart forgives everyone, which the free tries
 * make no cheaper to abuse than waiting.
 */
export const makeUnlockLimiter = (
  clock: Clock,
  limits: UnlockLimits = DEFAULT_UNLOCK_LIMITS,
): UnlockLimiter => {
  const entries = new Map<string, Entry>();
  const now = (): number => clock.now().getTime();

  const forgetOld = (): void => {
    const cutoff = now() - limits.forgetAfterMs;
    for (const [key, entry] of entries) {
      if (entry.last < cutoff && entry.until < now()) {
        entries.delete(key);
      }
    }
    // still too many: the oldest go
    for (const key of entries.keys()) {
      if (entries.size < limits.maxClients) {
        break;
      }
      entries.delete(key);
    }
  };

  return {
    waitMs: (key) => Math.max(0, (entries.get(key)?.until ?? 0) - now()),
    failed: (key) => {
      forgetOld();
      const entry = entries.get(key) ?? { fails: 0, until: 0, last: 0 };
      entry.fails += 1;
      entry.last = now();
      const over = entry.fails - limits.freeTries;
      const wait =
        over < 1 ? 0 : Math.min(limits.maxWaitMs, limits.baseWaitMs * 2 ** Math.min(over - 1, 30));
      entry.until = now() + wait;
      // re-insert so the map stays in order of last use
      entries.delete(key);
      entries.set(key, entry);
      return wait;
    },
    succeeded: (key) => {
      entries.delete(key);
    },
  };
};
