import {
  ACCESS_STATUS_PATH,
  ACCESS_UNLOCK_PATH,
  AccessStatusSchema,
  CLIENT_HEADER,
  SPA_CLIENT_NAME,
  UnlockRefusalSchema,
} from '@onart/contracts';

import { errorCode, errorStatus } from '../lib/index.ts';

import type { AccessStatus } from '@onart/contracts';

/**
 * How an unlock ended: `ok` (the device is remembered, the cookie is set by the studio), a `wrong-password`, a
 * `wait` (too many tries: `retryAfterSec` seconds until the next one is looked at) or `unreachable` (the studio did not answer
 * in a way the page can read).
 */
export type UnlockOutcome =
  | { ok: true }
  | { ok: false; reason: 'wrong-password' }
  | { ok: false; reason: 'wait'; retryAfterSec: number }
  | { ok: false; reason: 'unreachable' };

/** The two calls of the guard page: not oRPC procedures, because they are the only ones open without a session. */
export interface AccessApi {
  /** Whether this device is held at the door; `null` when the studio did not answer. */
  status: () => Promise<AccessStatus | null>;
  /** Sends the password; never throws. */
  unlock: (password: string) => Promise<UnlockOutcome>;
}

/** A `fetch` the guard page can use: the browser's, or a fake in a test. */
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** The refusal of an unlock, read from the JSON body of a 401: `details.reason` and, for a wait, `details.retryAfterSec`. */
const refusalOf = (body: unknown): UnlockOutcome => {
  const details = (body as { details?: unknown } | null)?.details;
  const parsed = UnlockRefusalSchema.safeParse(details);
  if (parsed.success && parsed.data.reason === 'wait') {
    return { ok: false, reason: 'wait', retryAfterSec: parsed.data.retryAfterSec ?? 10 };
  }
  return { ok: false, reason: 'wrong-password' };
};

/**
 * The guard page's API over `fetch` at `origin` (`location.origin` in the browser): `GET /access/status` and
 * `POST /access/unlock` with the client header. The browser stores the device cookie the studio sets; the page never sees the token.
 */
export function createAccessApi(
  origin: string,
  doFetch: Fetcher = (...args) => fetch(...args),
): AccessApi {
  return {
    status: async () => {
      try {
        const answer = await doFetch(`${origin}${ACCESS_STATUS_PATH}`, {
          credentials: 'same-origin',
        });
        const parsed = AccessStatusSchema.safeParse(await answer.json());
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
    unlock: async (password) => {
      try {
        const answer = await doFetch(`${origin}${ACCESS_UNLOCK_PATH}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { [CLIENT_HEADER]: SPA_CLIENT_NAME, 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        if (answer.ok) {
          return { ok: true };
        }
        return answer.status === 401
          ? refusalOf(await answer.json())
          : { ok: false, reason: 'unreachable' };
      } catch {
        return { ok: false, reason: 'unreachable' };
      }
    },
  };
}

/**
 * Whether an error is the studio's "enter the password first": an oRPC error with the code `UNAUTHORIZED` or the
 * HTTP status 401. A call, a query or the event stream that gets one sends the SPA to the guard page.
 */
export function isUnauthorized(error: unknown): boolean {
  return errorCode(error) === 'UNAUTHORIZED' || errorStatus(error) === 401;
}
