import { DAY_MS } from './trash-acts.ts';

import type { Timers } from '../../system/index.ts';

/** A check that runs once when started and then a day after each run has ended. */
export interface DailyCheck {
  /** Runs the first check in the background and arms the daily one. */
  start(): void;
  /** Ends the daily check and waits for the one that runs. */
  stop(): Promise<void>;
}

/**
 * The loop of a check the studio repeats by itself: `check` once at the start, then a day after each run has ended, so a slow run
 * never overlaps the next. `check` must not reject (it keeps its own errors).
 */
export const makeDailyCheck = (timers: Timers, check: () => Promise<void>): DailyCheck => {
  let cancel: (() => void) | undefined;
  let inflight: Promise<void> = Promise.resolve();
  let stopped = false;

  const loop = (): void => {
    inflight = check().then(() => {
      if (!stopped) {
        cancel = timers.after(DAY_MS, loop);
      }
    });
  };

  return {
    start: loop,
    stop: async () => {
      stopped = true;
      cancel?.();
      await inflight;
    },
  };
};
