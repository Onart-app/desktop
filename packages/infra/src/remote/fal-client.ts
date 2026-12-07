import {
  SPEND_CURRENCY,
  type AppError,
  type ProviderFailureReason,
  type ProviderPrice,
} from '@onart/contracts';

import { z } from 'zod';

import {
  exchange,
  fetchPicture,
  oneLine,
  parseJson,
  providerFailureOf,
  readWithRetry,
} from './provider-wire.ts';

/** fal's queue API (`https://queue.fal.run`): the one address the real client uses, with the user's key. */
export const FAL_QUEUE_URL = 'https://queue.fal.run';

/** fal's platform API (`https://api.fal.ai`): where the prices are read. The key goes there only for a price read, never to a URL an answer names. */
export const FAL_PRICING_URL = 'https://api.fal.ai';

/** How long a whole price read, its retries included, may take: a price is a convenience, never a reason to hold a call back. */
export const FAL_PRICE_READ_MS = 8000;

/** How long one call to the provider may wait for its picture, from the submit to the end (the deadline of a job). */
export const FAL_DEADLINE_MS = 10 * 60_000;

/** The pause between two reads of a request's status. */
export const FAL_POLL_MS = 1000;

/** How long the provider's cancel is waited for once a job was cancelled. */
const CANCEL_TIMEOUT_MS = 10_000;

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface FalClientDeps {
  /** The queue API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The platform API's address, where prices are read ({@link FAL_PRICING_URL}); the fake's in a test, which serves both on one port. */
  readonly pricingUrl?: string | undefined;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** A request the provider accepted: its id and the URLs it gave for the request (the client never builds them). */
export interface FalQueued {
  readonly requestId: string;
  readonly statusUrl: string;
  readonly responseUrl: string;
  readonly cancelUrl: string;
}

/** Where a request stands. */
export type FalState = 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED';

/** What a finished request holds of its picture. */
export interface FalOutput {
  /** Where the first picture is. */
  readonly url: string;
  /** The seed the provider drew with, when it says. */
  readonly seed: number | undefined;
  /** The provider's safety checker flagged the picture (it is then black). */
  readonly flagged: boolean;
}

const SubmitAnswerSchema = z.object({
  request_id: z.string().min(1).max(200),
  status_url: z.string().min(1),
  response_url: z.string().min(1),
  cancel_url: z.string().min(1),
});
const StatusAnswerSchema = z.object({ status: z.enum(['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED']) });
const PricesAnswerSchema = z.object({
  prices: z.array(
    z.object({
      endpoint_id: z.string().min(1),
      unit_price: z.number().nonnegative(),
      unit: z.string(),
      currency: z.string(),
    }),
  ),
});
const OutputSchema = z.object({
  images: z.array(z.object({ url: z.string().min(1) })).min(1),
  seed: z.int().optional(),
  has_nsfw_concepts: z.array(z.boolean()).optional(),
});

/** The provider's own line of an error body: `{ detail: string }`, `{ detail: [{ msg }] }` or `{ error: string }`; never a request field. */
const messageOf = (body: unknown): string | undefined => {
  const parsed = z
    .object({
      detail: z.union([z.string(), z.array(z.object({ msg: z.string() }))]).optional(),
      error: z.string().optional(),
    })
    .safeParse(body);
  const { detail, error } = parsed.data ?? {};
  return typeof detail === 'string' ? detail : (detail?.[0]?.msg ?? error);
};

/** Whether a 422's `detail` says the content checker refused the prompt. */
const isContentRefusal = (body: unknown): boolean =>
  z
    .object({ detail: z.array(z.object({ type: z.string() })) })
    .safeParse(body)
    .data?.detail.some((item) => item.type === 'content_policy_violation') === true;

/** The words of a 403 that mean no money is left (a locked account, a spending limit): the rest of 403 is a key that may not do this. */
const NO_MONEY = /balance|credit|billing|locked|spending|limit|payment/i;

/** The reason a failed HTTP answer stands for, by the provider's documented statuses. */
const reasonOf = (
  status: number,
  body: unknown,
  message: string | undefined,
): ProviderFailureReason => {
  if (status === 401) {
    return 'auth';
  }
  if (status === 402) {
    return 'balance';
  }
  if (status === 403) {
    return NO_MONEY.test(message ?? '') ? 'balance' : 'auth';
  }
  if (status === 429) {
    return 'rate-limit';
  }
  if (status === 422 && isContentRefusal(body)) {
    return 'refused';
  }
  return status >= 500 ? 'unreachable' : 'other';
};

/** The failure of a call to fal, as every door reads it (`providerFailureOf` for fal). */
export const providerFailure = (
  reason: ProviderFailureReason,
  message?: string,
  cause?: unknown,
): AppError => providerFailureOf('fal', reason, message, cause);

/** An answer of the provider: its status and its JSON body (undefined when it is none). */
interface Answer {
  readonly status: number;
  readonly body: unknown;
}

/** The client of fal's queue API. */
export interface FalClient {
  /**
   * Sends the request once: never retried, since a lost answer may still have been charged, and never aborted by a cancel, since
   * the provider may queue and charge a call whose answer was dropped (it ends at its own request timeout).
   * @throws {AppError} `PROVIDER_FAILED`.
   */
  readonly submit: (
    endpoint: string,
    input: Readonly<Record<string, unknown>>,
  ) => Promise<FalQueued>;
  /** Where the request stands; a read, so a failure to reach the provider is tried again a few times. */
  readonly status: (queued: FalQueued, signal: AbortSignal) => Promise<FalState>;
  /** The finished request's output. @throws {AppError} `PROVIDER_FAILED` for a failed request or an output with no picture. */
  readonly result: (queued: FalQueued, signal: AbortSignal) => Promise<FalOutput>;
  /** The picture's bytes, fetched without the key; a read, tried again like `status`. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /** Asks the provider to drop the request. Best effort: it never throws, the job ends `cancelled` either way. */
  readonly cancel: (queued: FalQueued) => Promise<void>;
  /**
   * What the provider charges for each of the models, by endpoint: a read (tried again like `status`) that sends nothing at all while no key is
   * stored. A model the provider did not price, or priced in a unit or a currency the studio does not count, is left out.
   * @throws {AppError} `PROVIDER_FAILED` when the provider cannot be reached or does not accept the key.
   */
  readonly prices: (
    endpoints: readonly string[],
    signal: AbortSignal,
  ) => Promise<Record<string, ProviderPrice> | undefined>;
}

/** The calls the client makes over `fetch`, with the key, the origin guard and the read retry. */
interface Wire {
  /**
   * A call with the key to a URL on the queue's own origin (or on `origin`, which only the client's own price read names); a failed
   * status is turned into its `PROVIDER_FAILED`.
   */
  readonly keyed: (
    method: 'GET' | 'POST' | 'PUT',
    url: string,
    options: { readonly signal: AbortSignal; readonly body?: unknown; readonly origin?: string },
  ) => Promise<Answer>;
  /** Runs a read, trying again after a pause when the provider could not be reached or answered 5xx (any other status is its word). */
  readonly read: <T>(signal: AbortSignal, attempt: () => Promise<T>) => Promise<T>;
}

const makeWire = (deps: FalClientDeps): Wire => {
  const origin = new URL(deps.baseUrl).origin;
  return {
    keyed: async (method, url, { origin: allowed = origin, ...options }) => {
      if (new URL(url).origin !== allowed) {
        throw providerFailure('other', 'the provider named a URL outside its own address');
      }
      const key = deps.key();
      if (key === undefined || key === '') {
        throw providerFailure('auth', 'no key is stored');
      }
      const raw = await exchange(
        { provider: 'fal', fetch: deps.fetch },
        { method, url, ...options, authorization: `Key ${key}` },
      );
      const answer = { status: raw.status, body: parseJson(new TextDecoder().decode(raw.bytes)) };
      if (answer.status >= 200 && answer.status < 300) {
        return answer;
      }
      const message = oneLine(messageOf(answer.body) ?? '', key);
      throw providerFailure(reasonOf(answer.status, answer.body, message), message);
    },
    read: (signal, attempt) => readWithRetry(deps.sleep, signal, attempt),
  };
};

/** The unit a provider names (`image`, `images`, `megapixels`) as the studio's unit, or undefined for one it does not count. */
const unitOf = (unit: string): ProviderPrice['unit'] | undefined => {
  if (/^images?$/i.test(unit)) {
    return 'image';
  }
  return /^mega-?pixels?$/i.test(unit) ? 'megapixel' : undefined;
};

/** One row of the price list as an entry by endpoint; no entry for a unit or a currency the studio does not count (never assumed). */
const priceOf = (row: {
  endpoint_id: string;
  unit_price: number;
  unit: string;
  currency: string;
}): [string, ProviderPrice][] => {
  const unit = unitOf(row.unit);
  return unit === undefined || row.currency.toUpperCase() !== SPEND_CURRENCY
    ? []
    : [[row.endpoint_id, { amount: row.unit_price, unit, currency: SPEND_CURRENCY }]];
};

/**
 * Builds the client of fal's queue API (`Authorization: Key …`). It talks to the URLs the submit answer gave (the queue API's
 * docs: a URL built from the endpoint path answers 405) and only when they stand on the queue's own origin, so the key never
 * goes to another host; the picture's URL (the CDN) is fetched with no key at all.
 */
export const makeFalClient = (deps: FalClientDeps): FalClient => {
  const wire = makeWire(deps);
  return {
    submit: async (endpoint, input) => {
      const answer = await wire.keyed('POST', `${deps.baseUrl}/${endpoint}`, {
        signal: new AbortController().signal, // never aborted: only the request's own timeout ends it
        body: input,
      });
      const parsed = SubmitAnswerSchema.safeParse(answer.body);
      if (!parsed.success) {
        throw providerFailure('other', 'the answer to the submit names no request');
      }
      return {
        requestId: parsed.data.request_id,
        statusUrl: parsed.data.status_url,
        responseUrl: parsed.data.response_url,
        cancelUrl: parsed.data.cancel_url,
      };
    },
    status: (queued, signal) =>
      wire.read(signal, async () => {
        const answer = await wire.keyed('GET', queued.statusUrl, { signal });
        const parsed = StatusAnswerSchema.safeParse(answer.body);
        if (!parsed.success) {
          throw providerFailure('other', 'the status has no known state');
        }
        return parsed.data.status;
      }),
    result: (queued, signal) =>
      wire.read(signal, async () => {
        const answer = await wire.keyed('GET', queued.responseUrl, { signal });
        const parsed = OutputSchema.safeParse(answer.body);
        const first = parsed.data?.images[0];
        if (!parsed.success || first === undefined) {
          throw providerFailure('other', 'the result holds no picture');
        }
        return {
          url: first.url,
          seed: parsed.data.seed,
          flagged: parsed.data.has_nsfw_concepts?.some(Boolean) === true,
        };
      }),
    picture: (url, signal) =>
      wire.read(signal, () =>
        fetchPicture({ provider: 'fal', fetch: deps.fetch, baseUrl: deps.baseUrl }, url, signal),
      ),
    prices: async (endpoints, signal) => {
      const key = deps.key();
      if (key === undefined || key === '' || endpoints.length === 0) {
        return undefined; // no key, no request: a price read is never made before a key exists
      }
      const pricing = new URL('/v1/models/pricing', deps.pricingUrl ?? FAL_PRICING_URL);
      pricing.searchParams.set('endpoint_id', endpoints.join(','));
      return wire.read(signal, async () => {
        const answer = await wire.keyed('GET', pricing.href, { signal, origin: pricing.origin });
        const parsed = PricesAnswerSchema.safeParse(answer.body);
        if (!parsed.success) {
          throw providerFailure('other', 'the price list is not in a shape the studio reads');
        }
        return Object.fromEntries(parsed.data.prices.flatMap(priceOf));
      });
    },
    cancel: async (queued) => {
      try {
        await wire.keyed('PUT', queued.cancelUrl, {
          signal: AbortSignal.timeout(CANCEL_TIMEOUT_MS),
        });
      } catch {
        // the job ends cancelled whatever the provider answers: it may have finished the request already or not know it
      }
    },
  };
};
