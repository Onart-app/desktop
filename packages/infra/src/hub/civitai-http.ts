import { AppError } from '@onart/contracts';

import { cancelBody } from './hf-body.ts';
import { hubFailure } from './hf-errors.ts';
import { signalsOf, wireFailure } from './hf-http.ts';
import { backoffAt } from './hf-rate.ts';
import { jsonOf } from './hf-urls.ts';

/** Options of {@link makeCivitaiHttp}. */
export interface CivitaiHttpOptions {
  fetch: typeof fetch;
  /** The origin of the API: the key goes to it and nowhere else. */
  baseUrl: string;
  /** The key now stored, read at each request; `undefined` when none is. */
  key: () => string | undefined;
  timeoutMs: number;
  /** Epoch ms. */
  now: () => number;
  /** Waits `ms` (ends early, rejecting, when `signal` aborts). */
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** How many times a 429 is waited out and asked again before it is reported. */
const MAX_RETRIES = 3;
/** The longest wait the client sits through itself (three of them still fit one call's 30 s); a longer `Retry-After` is reported (`rate-limited`, `retryAt`) and the caller pauses. */
const MAX_WAIT_MS = 8000;
const SOURCE = 'Civitai';

/** What one request learnt: the answer, and whether the key went with it. */
interface Sent {
  readonly response: Response;
  readonly keySent: boolean;
}

/** The Civitai HTTP layer: one JSON GET with the key as a bearer, 429 waited out, a refusal told apart. */
export interface CivitaiHttp {
  /**
   * The JSON of `path` (with `query`) on the API. The key goes in the `Authorization` header of this request only, never in the URL; a redirect is
   * never followed (so the key can go nowhere else). A 429 is waited out (the answer's `Retry-After`, else 1 s, 2 s, 4 s) up to three times and
   * then reported as `rate-limited` (`retryAt`); a 401 that carried the key is asked once more without it (a public list goes on); a 401 or 403 left is
   * `gated` (`keySent`), any other status `http`, a body that is not JSON `format`, no answer `offline`.
   */
  getJson(
    path: string,
    query: URLSearchParams,
    options?: { signal?: AbortSignal | undefined },
  ): Promise<unknown>;
}

/** Builds the transport. */
export function makeCivitaiHttp(options: CivitaiHttpOptions): CivitaiHttp {
  const base = options.baseUrl.replace(/\/+$/, '');

  /** One request; a 429 is waited out and sent again. */
  const send = async (url: string, withKey: boolean, signal: AbortSignal): Promise<Sent> => {
    for (let attempt = 0; ; attempt += 1) {
      const key = withKey ? options.key() : undefined;
      const keySent = key !== undefined && key !== '';
      const response = await options.fetch(url, {
        headers: {
          accept: 'application/json',
          ...(keySent ? { authorization: `Bearer ${key}` } : {}),
        },
        redirect: 'manual',
        signal,
      });
      if (response.status !== 429) {
        return { response, keySent };
      }
      await cancelBody(response);
      const now = options.now();
      const retryAt = backoffAt(response, now, attempt);
      if (attempt >= MAX_RETRIES || retryAt - now > MAX_WAIT_MS) {
        throw hubFailure('rate-limited', 'Civitai answered 429: too many requests', { retryAt });
      }
      await options.sleep(Math.max(0, retryAt - now), signal);
    }
  };

  const answer = async (sent: Sent, first: Sent | undefined): Promise<unknown> => {
    const { response } = sent;
    if (response.ok) {
      return jsonOf(response, SOURCE);
    }
    await cancelBody(response);
    const { status } = response;
    if (status === 401 || status === 403) {
      throw hubFailure('gated', `Civitai answered ${String(status)}: a key is needed or refused`, {
        status,
        keySent: sent.keySent || first?.keySent === true,
      });
    }
    throw hubFailure('http', `Civitai answered ${String(status)}`, { status });
  };

  const get = async (url: string, signal: AbortSignal): Promise<unknown> => {
    const first = await send(url, true, signal);
    if (first.keySent && first.response.status === 401) {
      // Civitai does not take the key: the call goes on without it, so a public list is still served
      await cancelBody(first.response);
      return answer(await send(url, false, signal), first);
    }
    return answer(first, undefined);
  };

  return {
    getJson: async (path, query, runOptions = {}) => {
      const { signal, timeout } = signalsOf(runOptions.signal, options.timeoutMs);
      const text = query.toString();
      try {
        return await get(`${base}${path}${text === '' ? '' : `?${text}`}`, signal);
      } catch (error) {
        throw error instanceof AppError
          ? error
          : wireFailure(error, runOptions.signal, timeout, SOURCE);
      }
    },
  };
}
