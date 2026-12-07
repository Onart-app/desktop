/**
 * The idle quit of an app instance: an agent that died leaves its instance behind, so
 * an instance leaves by itself after `idleMs` without an authorized API request. The time is read through
 * {@link ClockPort}; the quit is a callback, so the guard knows nothing of Electron.
 */
import type { ClockPort } from './ports.ts';

/** How often the guard looks at the clock (it also checks sooner when the idle limit is shorter). */
export const IDLE_CHECK_MS = 15_000;

/** What the guard watches. */
export interface IdleWatch {
  readonly clock: ClockPort;
  /** How long without a request is too long, in milliseconds. */
  readonly idleMs: number;
  /** Epoch milliseconds of the last authorized request; 0 before any. */
  readonly lastRequestAt: () => number;
  /** Runs once when the limit is reached. */
  readonly onIdle: () => void;
}

/**
 * Starts the guard now: the idle time counts from the start or from the last request, whichever is
 * later. Returns the function that stops it (the instance is leaving for another reason).
 */
export const watchIdle = (watch: IdleWatch): (() => void) => {
  const startedAt = watch.clock.now();
  let fired = false;
  const stop = watch.clock.every(Math.min(IDLE_CHECK_MS, watch.idleMs), () => {
    const lastSeen = Math.max(startedAt, watch.lastRequestAt());
    if (fired || watch.clock.now() - lastSeen < watch.idleMs) return;
    fired = true;
    stop();
    watch.onIdle();
  });
  return stop;
};
