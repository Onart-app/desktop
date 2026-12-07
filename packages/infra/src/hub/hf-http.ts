import { AppError, CIVITAI_IMAGE_HOST } from '@onart/contracts';

import { cancelBody } from './hf-body.ts';
import { hubFailure } from './hf-errors.ts';
import { makeRateTracker } from './hf-rate.ts';

import type { RateInfo, RateTracker } from './hf-rate.ts';

/** Options of {@link makeHfHttp}. */
export interface HfHttpOptions {
  fetch: typeof fetch;
  baseUrl: string;
  token: () => string | undefined;
  timeoutMs: number;
  now: () => number;
}

/** A call's options. */
export interface GetInit {
  headers?: Record<string, string>;
  /** Statuses besides 2xx the caller handles itself (a 404 README, a 416 range). */
  accept?: readonly number[];
  /** A 401/403 means the repo is gated (a repo or file call), not that the call is wrong. */
  gatedOn401?: boolean;
}

/** One call's context: its abort signal is bound, and `get` follows redirects only inside Hugging Face. */
export interface Call {
  get(url: string, init?: GetInit): Promise<Response>;
}

/** The HTTP layer of the hub client. */
export interface HfHttp {
  /**
   * Runs `work` with a call context bound to the caller's `signal` and a timeout. A wire failure inside it (refused
   * connection, timeout, a body cut off) becomes `offline`; the caller's abort becomes `cancelled`.
   */
  run<T>(
    work: (call: Call) => Promise<T>,
    options?: { signal?: AbortSignal | undefined; timeoutMs?: number },
  ): Promise<T>;
  rate(): RateInfo;
}

/** A URL (absolute, or relative to `from`), or the `format` failure. */
function parseUrl(raw: string, from: URL | undefined): URL {
  try {
    return new URL(raw, from);
  } catch (error) {
    throw hubFailure('format', 'Hugging Face sent a URL that cannot be read', {}, error);
  }
}

/** The failure of a call that threw on the wire: the caller's abort, a timeout, or no connection. `source` is the host's name in the message. */
export const wireFailure = (
  error: unknown,
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
  source = 'Hugging Face',
) =>
  caller?.aborted === true
    ? hubFailure('cancelled', `The ${source} call was cancelled`, {}, error)
    : hubFailure(
        'offline',
        timeout.aborted ? `${source} did not answer in time` : `${source} cannot be reached`,
        { timeout: timeout.aborted },
        error,
      );

const MAX_HOPS = 6;
const HF_HOST = /(^|\.)(huggingface\.co|hf\.co)$/;

/** The timeout and the caller's abort as one signal. */
export function signalsOf(
  caller: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; timeout: AbortSignal } {
  const timeout = AbortSignal.timeout(timeoutMs);
  return { signal: caller === undefined ? timeout : AbortSignal.any([caller, timeout]), timeout };
}

/** A URL with no user info. */
const isPlain = (url: URL): boolean => url.username === '' && url.password === '';

/** An https URL on a host the client may reach besides `baseUrl`'s: Hugging Face's (the API, the resolver, the CDN) and Civitai's picture host. Neither ever gets the token. */
const onHuggingFace = (url: URL): boolean =>
  url.protocol === 'https:' && (HF_HOST.test(url.hostname) || url.hostname === CIVITAI_IMAGE_HOST);

/** Whether the caller handles this status itself. */
const accepts = (init: GetInit, status: number): boolean => init.accept?.includes(status) === true;

/** The target of a redirect answer, or `undefined` when the answer is not a redirect. */
function redirectOf(response: Response, from: URL): URL | undefined {
  const location = response.headers.get('location');
  return response.status >= 300 && response.status < 400 && location !== null
    ? parseUrl(location, from)
    : undefined;
}

/** Hugging Face's own words of a refusal (`X-Error-Message`), kept short; `''` when it gave none. */
const wordsOf = (response: Response): string =>
  response.headers.get('x-error-message')?.trim().slice(0, 300) ?? '';

/** Whether the token went with the call, and the host's words when it refused it. */
interface KeyFact {
  readonly keySent: boolean;
  readonly said: string;
}

/** Whether a 401 or 403 means a gated repo for this call. */
const meansGated = (status: number, init: GetInit): boolean =>
  (status === 401 || status === 403) && init.gatedOn401 === true;

/** The failure of an answer that is not 2xx and not one the caller handles: rate-limited, gated (with the token's fact) or plain http. */
function statusErrorOf(
  tracker: RateTracker,
  response: Response,
  init: GetInit,
  key: KeyFact,
): AppError {
  const { status } = response;
  if (status === 429) {
    return hubFailure('rate-limited', 'Hugging Face answered 429: too many requests', {
      retryAt: tracker.retryAt(response),
    });
  }
  if (!meansGated(status, init)) {
    return hubFailure('http', `Hugging Face answered ${String(status)}`, { status });
  }
  // with a token sent, the refusal is Hugging Face's own word on this account (a token it does not take, the licence not accepted)
  return hubFailure('gated', `Hugging Face answered ${String(status)}: the repo needs a login`, {
    status,
    keySent: key.keySent,
    ...(key.keySent && key.said !== '' ? { message: key.said } : {}),
  });
}

/**
 * The transport under `HubClient`: redirects are followed by hand so every hop is checked
 * (same origin as `baseUrl`, or https on a Hugging Face host; never user info), the token goes only to `baseUrl`'s
 * origin, and the `RateLimit` header of every answer feeds `rate()`.
 */
export function makeHfHttp(options: HfHttpOptions): HfHttp {
  const base = new URL(options.baseUrl);
  const tracker = makeRateTracker(options.now);

  const allowed = (url: URL): boolean =>
    isPlain(url) && (url.origin === base.origin || onHuggingFace(url));

  const statusError = (response: Response, init: GetInit, key: KeyFact): AppError =>
    statusErrorOf(tracker, response, init, key);

  /** One request; `keySent` says whether it carried the token (only `baseUrl`'s origin gets it, and never a `bare` one). */
  const hop = async (
    url: URL,
    init: GetInit,
    signal: AbortSignal,
    bare: boolean,
  ): Promise<{ response: Response; keySent: boolean }> => {
    const headers = new Headers(init.headers);
    const token = !bare && url.origin === base.origin ? options.token() : undefined;
    const keySent = token !== undefined && token !== '';
    if (keySent) {
      headers.set('authorization', `Bearer ${token}`);
    }
    return { response: await options.fetch(url, { headers, signal, redirect: 'manual' }), keySent };
  };

  const answer = async (response: Response, init: GetInit, key: KeyFact): Promise<Response> => {
    if (response.ok || accepts(init, response.status)) {
      return response;
    }
    await cancelBody(response);
    throw statusError(response, init, key);
  };

  const get = async (rawUrl: string, init: GetInit, signal: AbortSignal): Promise<Response> => {
    let url = parseUrl(rawUrl, undefined);
    // the host's words when it refused the token (a 401): the call goes on without it, so a public list or file is served
    let refused: string | undefined;
    for (let hops = 0; hops <= MAX_HOPS; hops += 1) {
      if (!allowed(url)) {
        throw hubFailure('format', `Refused a request to ${url.host}: not Hugging Face`, {
          host: url.host,
        });
      }
      let { response, keySent } = await hop(url, init, signal, refused !== undefined);
      tracker.observe(response);
      if (keySent && response.status === 401) {
        refused = wordsOf(response);
        await cancelBody(response);
        ({ response, keySent } = await hop(url, init, signal, true));
        tracker.observe(response);
      }
      const target = redirectOf(response, url);
      if (target === undefined) {
        return answer(
          response,
          init,
          refused === undefined
            ? { keySent, said: wordsOf(response) }
            : { keySent: true, said: refused },
        );
      }
      await cancelBody(response);
      url = target;
    }
    throw hubFailure('format', 'Hugging Face redirected too many times');
  };

  return {
    run: async (work, runOptions = {}) => {
      const { signal, timeout } = signalsOf(
        runOptions.signal,
        runOptions.timeoutMs ?? options.timeoutMs,
      );
      try {
        return await work({ get: (url, init = {}) => get(url, init, signal) });
      } catch (error) {
        throw error instanceof AppError ? error : wireFailure(error, runOptions.signal, timeout);
      }
    },
    rate: () => tracker.rate(),
  };
}
