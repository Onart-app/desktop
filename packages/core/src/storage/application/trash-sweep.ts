import { DAY_MS } from './trash-acts.ts';

import type { SweepReport, TrashActs } from './trash-acts.ts';
import type { Timers } from '../../system/index.ts';
import type { TrashAfterDays } from '@onart/contracts';

/** What {@link makeTrashSweep} needs. */
export interface TrashSweepDeps {
  readonly acts: Pick<TrashActs, 'sweep'>;
  /** The period in force now, read at each check (the setting is live): `null` is «Ніколи», and nothing is deleted. */
  readonly days: () => TrashAfterDays;
  readonly timers: Timers;
  /** A check that deleted frames: how many and how many bytes (the log's line). */
  readonly onSwept: (report: SweepReport) => void;
  /** A check that failed or was refused (the gallery is moving): the next check tries again. */
  readonly onError: (error: unknown) => void;
}

/** The check of the trash's period, at start and then once a day. */
export interface TrashSweep {
  /** Checks now (once at start, then each day by itself); never rejects. */
  check(): Promise<void>;
  /** Runs the first check in the background and arms the daily one. */
  start(): void;
  /** Ends the daily check and waits for the one that runs. */
  stop(): Promise<void>;
}

/**
 * Builds the check that empties the trash by itself after the period the user set: once when the studio is ready, then a day after
 * each check has ended. With no period set it deletes nothing. A change of the period is read by the next check, never by a sweep of
 * its own: the user has a day to take it back.
 */
export const makeTrashSweep = (deps: TrashSweepDeps): TrashSweep => {
  let cancel: (() => void) | undefined;
  let inflight: Promise<void> = Promise.resolve();
  let stopped = false;

  const check = async (): Promise<void> => {
    try {
      const report = await deps.acts.sweep(deps.days());
      if (report.purged > 0) {
        deps.onSwept(report);
      }
    } catch (error) {
      deps.onError(error);
    }
  };

  const loop = (): void => {
    inflight = check().then(() => {
      if (!stopped) {
        cancel = deps.timers.after(DAY_MS, loop);
      }
    });
  };

  return {
    check,
    start: loop,
    stop: async () => {
      stopped = true;
      cancel?.();
      await inflight;
    },
  };
};
