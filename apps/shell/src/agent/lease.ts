/**
 * The lease: polite mutual exclusion between agents on one instance. One
 * holder at a time, keyed by the caller's name, renewed by each request of the holder and expiring
 * after {@link LEASE_TTL_SEC}. Pure; the clock is injected.
 */

/** How long a lease lasts without another request of its holder. */
export const LEASE_TTL_SEC = 20;

/** The lease's answer: granted, or who holds it and for how long still. */
export type LeaseDecision =
  | { readonly granted: true }
  | { readonly granted: false; readonly holder: string; readonly ttlSec: number };

/** One instance's lease. */
export interface Lease {
  /** Grants a free or expired lease, renews the holder's own, refuses anyone else. */
  acquire(caller: string): LeaseDecision;
  /** Gives the lease back when `caller` holds it; true when it did. */
  release(caller: string): boolean;
  /** The holder now, or undefined when free or expired. */
  holder(): string | undefined;
}

/** A fresh lease; `now` is the clock in milliseconds. */
export const createLease = (now: () => number = Date.now, ttlSec = LEASE_TTL_SEC): Lease => {
  let held: { readonly caller: string; readonly expiresAt: number } | undefined;
  const live = (): typeof held => (held !== undefined && now() < held.expiresAt ? held : undefined);
  return {
    acquire: (caller) => {
      const current = live();
      if (current !== undefined && current.caller !== caller) {
        return {
          granted: false,
          holder: current.caller,
          ttlSec: Math.max(1, Math.ceil((current.expiresAt - now()) / 1000)),
        };
      }
      held = { caller, expiresAt: now() + ttlSec * 1000 };
      return { granted: true };
    },
    release: (caller) => {
      if (live()?.caller !== caller) return false;
      held = undefined;
      return true;
    },
    holder: () => live()?.caller,
  };
};
