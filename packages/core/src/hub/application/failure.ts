import { AppError } from '@onart/contracts';

import type { HubFetchState } from '@onart/contracts';

/** How a Hugging Face call failed, as the hub reports it. */
export type HubFailureReason = 'offline' | 'rate-limited' | 'failed';

/** A failed call, read: why, and the earliest time (epoch ms) another try is polite. */
export interface HubFailure {
  readonly reason: HubFailureReason;
  readonly retryAt: number;
}

/** The `details.reason` of an `AppError`, or `undefined`. */
export function reasonOf(error: unknown): string | undefined {
  if (!(error instanceof AppError)) {
    return undefined;
  }
  const reason = error.details?.reason;
  return typeof reason === 'string' ? reason : undefined;
}

/** `details.retryAt` as epoch ms (a number, or an ISO string), when the error has one. */
function retryAtOf(error: unknown): number | undefined {
  if (!(error instanceof AppError)) {
    return undefined;
  }
  const retryAt = error.details?.retryAt;
  if (typeof retryAt === 'number') {
    return retryAt;
  }
  const parsed = typeof retryAt === 'string' ? Date.parse(retryAt) : Number.NaN;
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Sorts an error from the client: `offline` and `rate-limited` keep their name (the second with HF's `retryAt`), every
 * other error is `failed`. The retry time defaults to `now + retryMs`.
 */
export function failureOf(error: unknown, now: number, retryMs: number): HubFailure {
  const reason = reasonOf(error);
  if (reason === 'offline') {
    return { reason, retryAt: now + retryMs };
  }
  if (reason === 'rate-limited') {
    return { reason, retryAt: Math.max(retryAtOf(error) ?? 0, now + 1_000) };
  }
  return { reason: 'failed', retryAt: now + retryMs };
}

/** A fetch state for the contracts: fresh data, or the failure that made the shown data stale. */
export function fetchStateOf(fetchedAt: number | undefined, failure?: HubFailure): HubFetchState {
  return {
    state: failure?.reason ?? 'fresh',
    ...(fetchedAt === undefined ? {} : { fetchedAt: new Date(fetchedAt).toISOString() }),
    ...(failure === undefined ? {} : { retryAt: new Date(failure.retryAt).toISOString() }),
  };
}
