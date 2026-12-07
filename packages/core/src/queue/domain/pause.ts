import { AppError, PAUSED_REASON } from '@onart/contracts';

/**
 * The reason a pause aborts the running job's (or helper call's) signal with. The engine stops the way it stops for a cancel (one
 * path); `RunJob` reads this reason to leave the row as it is, so the scheduler puts the job back in the queue instead of ending it
 * `cancelled`, and a helper call waits again. A caller that sees it as an error reads `details.reason` `paused`.
 */
export const PAUSED: AppError = new AppError('CANCELLED', 'The queue was paused', {
  details: { reason: PAUSED_REASON },
});

/** True when `signal` was aborted by a pause (`PAUSED`), not by a cancel or a stop. */
export const isPauseAbort = (signal: AbortSignal): boolean => signal.reason === PAUSED;

/** True for the error a pause ends a call or a load with: `CANCELLED` with `details.reason` `paused` (`PAUSED` is one). */
export const isPausedError = (error: unknown): boolean =>
  error instanceof AppError &&
  error.code === 'CANCELLED' &&
  error.details?.reason === PAUSED_REASON;

/**
 * The reason the studio's own stop aborts the running job's signal with. A job ends `cancelled` as for any cancel, except a remote
 * model's, which `RunJob` ends `failed` `interrupted`: its call was sent and may have been charged, as after a crash.
 */
export const STOPPING: AppError = new AppError('CANCELLED', 'The studio is stopping');

/** True when `signal` was aborted by the studio's stop (`STOPPING`), not by a cancel or a pause. */
export const isStopAbort = (signal: AbortSignal): boolean => signal.reason === STOPPING;
