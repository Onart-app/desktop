import { randomUUID } from 'node:crypto';

import { AppError, DOOR_REFUSAL, roundMoney, SPEND_CURRENCY } from '@onart/contracts';
import { z } from 'zod';

import { afterAccepted, asNotCharged, readAccepted } from './paid-call-engine.ts';
import { pictureReader } from './picture-reader.ts';
import { pathOn, pollUntilDone, postCancel, readPolled } from './polled-call.ts';
import {
  makeKeyed,
  MAY_BE_CHARGED,
  NOT_CHARGED,
  oneLine,
  postOnce,
  providerFailureOf,
  UNREACHABLE_ON_5XX,
  withDetails,
} from './provider-wire.ts';

import type { DrawnPicture, Keyed } from './provider-wire.ts';
import type { RemoteRun } from './remote-engine.ts';

/** Higgsfield's API (`https://api.higgsfield.ai`): the one address the real client uses, with the user's `<Key ID>:<secret>`. */
export const HIGGSFIELD_URL = 'https://api.higgsfield.ai';

/** The pause between two reads of a request. */
const HIGGSFIELD_POLL_MS = 3000;

/** How long a call waits for its picture, from the paid POST to the end. */
const HIGGSFIELD_RESULT_MS = 10 * 60_000;

/** How many reads of a request in a row may fail before the call is given up: one that fails is read again. */
const HIGGSFIELD_POLL_FAILURES = 5;

/** How long the check of a key (a price quote) may wait for the service: a person is waiting on the answer. */
const KEY_CHECK_MS = 15_000;

/** The path the check of a key quotes: the cheapest model the service lists, with the shortest body that model takes. */
const KEY_CHECK_PATH = 'z-image/turbo';

/** The status a request is in while it runs: from here on the service cannot cancel it. */
const RUNNING = 'in_progress';

/** What a 403 says when it is about the key and not the balance (the service answers both under one status). */
const KEY_WORDS = /key|credential|token|expired|disabled/i;

/** One call to a model: its path (`higgsfield-ai/soul/standard`), its JSON body, and what is left of the monthly limit for it, when one is set. */
export interface HiggsfieldRequest {
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
  /** What is left of this month's limit in dollars; the quote is judged against it before the call is sent. */
  readonly spendLeft?: number | undefined;
}

/** The client of Higgsfield's API (`Authorization: Key <Key ID>:<secret>`). */
export interface HiggsfieldClient {
  /**
   * Draws one picture: the price of the call is quoted first (`POST /estimate/<path>`, which charges nothing), a quote past the monthly
   * limit ends the call, and only an answered quote within it lets the one paid POST go (never retried, never aborted by a cancel); then
   * the request is read until it ends. A cancel while it is queued posts its cancel address; once it runs it cannot be stopped, so it is
   * read to its end and its picture is kept. The provider's id of the call is reported to `run` as soon as the POST is answered, and a
   * failure after that is typed as possibly charged, except a request the service ended as `failed`, `nsfw` or cancelled (never billed).
   * The picture is answered as its address, with the quote as its cost.
   * @throws {AppError} `PROVIDER_FAILED`: `auth` for a refused key, `balance` for no credit, `rate-limit` (429), `refused` for a picture
   * the service's moderation stopped, `other` with the service's own line (400, 422, a failed request), `unreachable` (5xx, no answer),
   * `timeout` for a request that never ended; `CONFLICT` `spend-limit` for a quote past the monthly limit.
   */
  readonly draw: (request: HiggsfieldRequest, run: RemoteRun) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named; the key rides along to the API's own host alone. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * Asks the service about the key with a price quote (nothing is generated or charged, within a short time): it resolves for a key the
   * service accepts, even one whose account has no credit.
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a key the service refuses (401, or 403 about the key).
   */
  readonly check: (signal: AbortSignal) => Promise<void>;
}

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface HiggsfieldClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, `<Key ID>:<secret>`, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The clock of the deadline, in ms. */
  readonly now: () => number;
}

const QuoteSchema = z.looseObject({ usd: z.union([z.string(), z.number()]) });

const SubmittedSchema = z.looseObject({
  request_id: z.string().min(1).max(200),
  status: z.string().optional(),
  status_url: z.string().nullish(),
  cancel_url: z.string().nullish(),
});
type Submitted = z.infer<typeof SubmittedSchema>;

const RequestSchema = z.looseObject({
  status: z.string(),
  error: z.string().nullish(),
  images: z.array(z.looseObject({ url: z.string().nullish() })).nullish(),
});
type Request = z.infer<typeof RequestSchema>;

/**
 * A 403 read by what it says: the service answers a key that is disabled or expired and an account with no credit under the same status,
 * so the words of its `detail` tell them apart (a 403 that names the key is `auth`, any other is `balance`).
 */
const readForbidden = (error: unknown): unknown => {
  if (
    !(error instanceof AppError) ||
    error.code !== 'PROVIDER_FAILED' ||
    error.details?.status !== 403
  ) {
    return error;
  }
  const said = typeof error.details.message === 'string' ? error.details.message : undefined;
  return withDetails(
    providerFailureOf(
      'higgsfield',
      said !== undefined && KEY_WORDS.test(said) ? 'auth' : 'balance',
      said,
    ),
    { status: 403 },
  );
};

/** The keyed call with a 403 read by its words (see {@link readForbidden}). */
const reading =
  (keyed: Keyed): Keyed =>
  (method, path, options) =>
    keyed(method, path, options).catch((error: unknown) => {
      throw readForbidden(error);
    });

/**
 * The price the service quotes for a call (`POST /estimate/<path>` with the call's own body, answering `usd` as a decimal string):
 * nothing is generated and nothing charged. A quote that cannot be read stops the call before it is sent.
 */
const quoteOf = async (
  keyed: Keyed,
  request: Pick<HiggsfieldRequest, 'path' | 'body'>,
  signal: AbortSignal,
  timeoutMs?: number,
): Promise<number> => {
  const answer = await keyed('POST', `/estimate/${request.path}`, {
    signal,
    body: request.body,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }).catch(asNotCharged); // a quote charges nothing, whatever way it failed
  const quote = QuoteSchema.safeParse(answer.body);
  const dollars = quote.success ? Number(quote.data.usd) : Number.NaN;
  if (!Number.isFinite(dollars) || dollars < 0) {
    throw withDetails(providerFailureOf('higgsfield', 'other', 'the price quote cannot be read'), {
      [NOT_CHARGED]: true,
    });
  }
  return roundMoney(dollars);
};

/** The refusal of a call whose quote passes what is left of the monthly limit: nothing is sent. */
const overLimit = (dollars: number, left: number): AppError =>
  new AppError(
    'CONFLICT',
    `the quote of ${String(dollars)} ${SPEND_CURRENCY} is past what is left of this month's limit (${String(left)})`,
    {
      details: {
        reason: DOOR_REFUSAL.spendLimit,
        provider: 'higgsfield',
        price: dollars,
        left,
        currency: SPEND_CURRENCY,
      },
    },
  );

/** The one paid POST of a call: the service's handle of the request, or the failure of the answer (a call it accepted but did not name may still be charged). */
const submit = async (keyed: Keyed, request: HiggsfieldRequest): Promise<Submitted> => {
  const answer = await postOnce(keyed, {
    path: `/${request.path}`,
    body: request.body,
    headers: { 'idempotency-key': randomUUID() },
  });
  return readAccepted('higgsfield', SubmittedSchema, answer.body, 'request');
};

/**
 * What a request holds once it has ended: the picture's address when it completed, `undefined` while it waits or runs, a throw for any
 * other end. A request that failed, was held back by moderation or was cancelled was not billed; one that completed with no picture may
 * have been.
 */
const settle = (request: Request, key: string | undefined): string | undefined => {
  switch (request.status) {
    case 'completed': {
      const url = request.images?.[0]?.url;
      if (url === undefined || url === null || url === '') {
        throw withDetails(
          providerFailureOf('higgsfield', 'other', 'the request holds no picture'),
          {
            [MAY_BE_CHARGED]: true,
          },
        );
      }
      return url;
    }
    case 'failed':
      throw withDetails(
        providerFailureOf(
          'higgsfield',
          'other',
          oneLine(request.error ?? 'the request failed', key),
        ),
        { [NOT_CHARGED]: true },
      );
    case 'nsfw':
      throw withDetails(
        providerFailureOf('higgsfield', 'refused', 'the picture was held back by moderation'),
        { [NOT_CHARGED]: true },
      );
    case 'canceled':
      throw withDetails(providerFailureOf('higgsfield', 'other', 'the request was cancelled'), {
        [NOT_CHARGED]: true,
      });
    default:
      return undefined;
  }
};

/** Whether the deadline of the wait passed: a request that never ended. */
const timedOut = (error: unknown): boolean =>
  error instanceof AppError &&
  error.details?.reason === 'timeout' &&
  error.details[NOT_CHARGED] !== true;

/** What the wait for a request answers: its picture's address, and whether a cancel came while it ran (it could not be stopped). */
interface Waited {
  readonly url: string;
  readonly cancelledWhileRunning: boolean;
}

/**
 * Reads the request every {@link HIGGSFIELD_POLL_MS} until it ends: a read that fails is read again, a failed request ends the wait with
 * the service's own line, and the wait ends at the deadline. A cancel while the request is queued posts its cancel address, and the
 * request ends refunded; once it runs, the cancel is not honoured by the service, so the request is read on to its end.
 */
const waitForRequest = async (
  deps: HiggsfieldClientDeps,
  keyed: Keyed,
  first: Submitted,
  run: RemoteRun,
): Promise<Waited> => {
  const ours = new AbortController();
  const waiting: RemoteRun = { signal: ours.signal, onProgress: run.onProgress };
  let status = first.status ?? 'queued';
  const stopIfQueued = (): void => {
    if (status !== RUNNING) {
      ours.abort();
    }
  };
  run.signal.addEventListener('abort', stopIfQueued, { once: true });
  if (run.signal.aborted) {
    stopIfQueued();
  }
  try {
    const url = await pollUntilDone({
      provider: 'higgsfield',
      ...deps,
      run: waiting,
      everyMs: HIGGSFIELD_POLL_MS,
      withinMs: HIGGSFIELD_RESULT_MS,
      read: (failed) =>
        readPolled(
          {
            keyed,
            run: waiting,
            path: pathOn(
              first.status_url,
              deps.baseUrl,
              `/requests/${encodeURIComponent(first.request_id)}/status`,
            ),
            parse: (body) => RequestSchema.safeParse(body).data,
            failures: HIGGSFIELD_POLL_FAILURES,
          },
          failed,
        ),
      settle: (request) => {
        status = request.status;
        if (run.signal.aborted) {
          stopIfQueued();
        }
        return settle(request, deps.key());
      },
    });
    return { url, cancelledWhileRunning: run.signal.aborted };
  } catch (error) {
    if (!ours.signal.aborted && !timedOut(error)) {
      throw error;
    }
    const cancelled = await postCancel(
      keyed,
      pathOn(
        first.cancel_url,
        deps.baseUrl,
        `/requests/${encodeURIComponent(first.request_id)}/cancel`,
      ),
    );
    if (!cancelled) {
      throw error;
    }
    // a request cancelled while it waited is refunded
    throw withDetails(
      timedOut(error)
        ? providerFailureOf('higgsfield', 'timeout')
        : providerFailureOf('higgsfield', 'other', 'the request was cancelled'),
      { [NOT_CHARGED]: true },
    );
  } finally {
    run.signal.removeEventListener('abort', stopIfQueued);
  }
};

/** The key's value for a picture's address: only the API's own host gets it, never a storage or a CDN host. */
const fileAuthorization =
  (deps: HiggsfieldClientDeps) =>
  (url: string): string | undefined => {
    const key = deps.key();
    if (key === undefined || key === '' || !URL.canParse(url)) {
      return undefined;
    }
    return new URL(url).origin === new URL(deps.baseUrl).origin ? `Key ${key}` : undefined;
  };

/**
 * Builds the client of Higgsfield's API. The key goes in the `Authorization` header of a request to the API's own address and nowhere
 * else; a picture's address on another host is fetched with no key at all.
 */
export const makeHiggsfieldClient = (deps: HiggsfieldClientDeps): HiggsfieldClient => {
  const keyed = reading(
    makeKeyed({
      ...deps,
      provider: 'higgsfield',
      wire: 'higgsfield',
      statusReasons: { 403: 'balance', ...UNREACHABLE_ON_5XX },
    }),
  );
  return {
    draw: async (request, run) => {
      const dollars = await quoteOf(keyed, request, run.signal);
      if (request.spendLeft !== undefined && dollars > request.spendLeft) {
        throw overLimit(dollars, request.spendLeft);
      }
      if (run.signal.aborted) {
        throw providerFailureOf('higgsfield', 'other', 'the call was cancelled before it was sent');
      }
      run.onProgress({ phase: 'running', quote: dollars }); // the studio holds the quote against the limit for the calls that start meanwhile
      const submitted = await submit(keyed, request);
      run.onProgress({ phase: 'running', requestId: submitted.request_id });
      try {
        const waited = await waitForRequest(deps, keyed, submitted, run);
        return {
          requestId: submitted.request_id,
          base64: undefined,
          url: waited.url,
          cost: dollars,
          ...(waited.cancelledWhileRunning ? { keptAfterCancel: true as const } : {}),
        };
      } catch (error) {
        throw afterAccepted('higgsfield', error, submitted.request_id);
      }
    },
    picture: pictureReader('higgsfield', { ...deps, authorization: fileAuthorization(deps) }),
    check: async (signal) => {
      await quoteOf(
        keyed,
        { path: KEY_CHECK_PATH, body: { prompt: 'a' } },
        signal,
        KEY_CHECK_MS,
      ).catch((error: unknown) => {
        // an account with no credit still holds a key the service accepts
        if (!(error instanceof AppError && error.details?.reason === 'balance')) {
          throw error;
        }
      });
    },
  };
};
