import { ENGINE_START_LIMIT_MS } from '../../engines/index.ts';

import type { Timers } from './ports.ts';

/** How long the engine has to confirm one act, counted from its start; past it the act is aborted and fails. */
export const UNCONFIRMED_MS = 120_000;

/**
 * The least a hold may take: it may start the engine first (a minute under load, three at its own limit) and then reads a big
 * file with no word for more than a minute. Given up too early, the part fails and a job that waits for it stays waiting.
 * A big part on a slower disk gets more ({@link holdLimitMs}); this is the floor.
 */
export const HOLD_UNCONFIRMED_MS = 300_000;

/** What a slow disk reads, in MiB per second (a hard drive under other load): a part's read is judged at this rate. */
const SLOW_DISK_MIB_PER_S = 40;

/**
 * How long a hold may stay silent for a part of `sizeMb`: the engine's start limit plus the part's read at a slow disk's rate,
 * never less than {@link HOLD_UNCONFIRMED_MS}. A part of unknown size gets the floor.
 */
export const holdLimitMs = (sizeMb: number | null | undefined): number =>
  Math.max(
    HOLD_UNCONFIRMED_MS,
    ENGINE_START_LIMIT_MS + Math.ceil(((sizeMb ?? 0) / SLOW_DISK_MIB_PER_S) * 1000),
  );

/**
 * Settles when `work` does, or after `UNCONFIRMED_MS` at the latest, and never fails: a best-effort call that hangs or fails
 * must not hold the lane (its part is then as the reading shows it).
 */
export const boundedBest = (timers: Timers, work: Promise<unknown>): Promise<void> =>
  new Promise<void>((resolve) => {
    const cancel = timers.after(UNCONFIRMED_MS, resolve);
    const done = (): void => {
      cancel();
      resolve();
    };
    work.then(done, done);
  });
