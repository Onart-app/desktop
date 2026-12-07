import { roundMoney } from '@onart/contracts';
import { z } from 'zod';

import { afterAccepted, asNotCharged } from './paid-call-engine.ts';
import { pictureReader } from './picture-reader.ts';
import { pollUntilDone, readPolled } from './polled-call.ts';
import {
  makeKeyed,
  MAY_BE_CHARGED,
  NOT_CHARGED,
  postOnce,
  providerFailureOf,
  withDetails,
} from './provider-wire.ts';

import type { AppError } from '@onart/contracts';
import type { DrawnPicture, Keyed } from './provider-wire.ts';
import type { RemoteRun } from './remote-engine.ts';

/** Ideogram's API (`https://api.ideogram.ai`): the one address the real client uses, with the user's key. */
export const IDEOGRAM_URL = 'https://api.ideogram.ai';

/** The pause between two reads of a generation. */
const IDEOGRAM_POLL_MS = 1500;

/** How long a call waits for its picture, from the paid POST to the end (the sync wait of the service is 265 s; a generation read is allowed longer). */
const IDEOGRAM_RESULT_MS = 10 * 60_000;

/** How many reads of a generation in a row may fail before the call is given up: one that fails is read again. */
const IDEOGRAM_POLL_FAILURES = 5;

/** How long the check of a key (a price quote) may wait for the service: a person is waiting on the answer. */
const KEY_CHECK_MS = 15_000;

/** The path (after `/v2/image/`) the check of a key quotes: the cheapest call that takes a key and a prompt. */
const KEY_CHECK_PATH = 'generate/ideogram-4-6';

/** One file of a request: the field it rides in, its name and bytes, and its type. */
export interface IdeogramFile {
  readonly field: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly mime: string;
}

/**
 * One call to an Ideogram endpoint: its path under `/v2/image/` (`generate/ideogram-4-6`, `precise-edit/ideogram-4-6`), the text fields of
 * its multipart body and the pictures it carries.
 */
export interface IdeogramRequest {
  readonly path: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly files: readonly IdeogramFile[];
}

/** What a call that draws is judged by before it is sent: the price the service quotes for it, in dollars. */
interface IdeogramQuote {
  /** The price of the call: the exact one, else the upper bound the service gives of an estimate. */
  readonly dollars: number;
}

/** The client of Ideogram's API (`Api-Key: …`). */
export interface IdeogramClient {
  /**
   * Draws one picture: the price of the call is quoted first (`?dry_run=true`, which charges nothing), and only an answered quote lets the
   * one paid POST (asynchronous, never retried, never aborted by a cancel) go; then the generation is read until it is `completed`. The
   * provider's id of the call is reported to `run` as soon as the POST is answered, and a failure after that is typed as possibly
   * charged, except a generation the service ended as `failed` (never billed). The picture is answered as its address, with the quote as
   * its cost.
   * @throws {AppError} `PROVIDER_FAILED`: `balance` for no credit (402), `rate-limit` for 429, `refused` for a prompt or a picture the
   * service's filter stopped, `auth` for a refused key.
   */
  readonly draw: (request: IdeogramRequest, run: RemoteRun) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named, fetched without the key; a read, tried again when the service is unreachable. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * Asks the service about the key with a price quote (nothing is generated or charged, within a short time).
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a key the service refuses (401 or 403).
   */
  readonly check: (signal: AbortSignal) => Promise<void>;
}

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface IdeogramClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The clock of the deadline, in ms. */
  readonly now: () => number;
}

const QuoteSchema = z.looseObject({
  usd_micros: z.number().nonnegative(),
  qualifier: z.string().optional(),
  upper_bound_usd_micros: z.number().nonnegative().nullish(),
});

const PictureSchema = z.looseObject({
  url: z.string().nullish(),
  is_image_safe: z.boolean().nullish(),
});

const SubmittedSchema = z.looseObject({ generation_id: z.string().min(1).max(200) });

const GenerationSchema = z.looseObject({
  status: z.string(),
  failure_reason: z.string().nullish(),
  data: z.array(PictureSchema).optional(),
});
type Generation = z.infer<typeof GenerationSchema>;

/** The service states its prices in millionths of a dollar. */
const MICROS_PER_DOLLAR = 1_000_000;

/** The multipart body of a request: its text fields, then its pictures. */
const formOf = (
  request: IdeogramRequest,
  extra: Readonly<Record<string, string>> = {},
): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...request.fields, ...extra })) {
    form.append(name, value);
  }
  for (const file of request.files) {
    form.append(file.field, new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
  }
  return form;
};

/** The address of an endpoint under `/v2/image/`. */
const endpointOf = (path: string): string => `/v2/image/${path}`;

/** The price the service quotes for a call: the same request with `dry_run=true`; nothing is generated and nothing charged. A quote that cannot be read stops the call before it is sent. */
const quoteOf = async (
  keyed: Keyed,
  request: IdeogramRequest,
  signal: AbortSignal,
  timeoutMs?: number,
): Promise<IdeogramQuote> => {
  const answer = await keyed('POST', `${endpointOf(request.path)}?dry_run=true`, {
    signal,
    form: formOf(request),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }).catch(asNotCharged); // a quote charges nothing, whatever way it failed
  const quote = QuoteSchema.safeParse(answer.body);
  if (!quote.success) {
    throw withDetails(providerFailureOf('ideogram', 'other', 'the price quote cannot be read'), {
      [NOT_CHARGED]: true,
    });
  }
  const { usd_micros: micros, qualifier, upper_bound_usd_micros: upper } = quote.data;
  return {
    dollars: roundMoney(
      ((qualifier === 'estimate' ? upper : undefined) ?? micros) / MICROS_PER_DOLLAR,
    ),
  };
};

/** One read of a generation: see {@link readPolled}. */
const readGeneration = (
  keyed: Keyed,
  id: string,
  run: RemoteRun,
  failed: number,
): Promise<Generation | undefined> =>
  readPolled(
    {
      keyed,
      run,
      path: `/v2/generations/${encodeURIComponent(id)}`,
      parse: (body) => GenerationSchema.safeParse(body).data,
      failures: IDEOGRAM_POLL_FAILURES,
    },
    failed,
  );

/**
 * The address of a completed generation's first picture. A picture the service's filter held back (`is_image_safe` false, no address) is
 * the content refusal, and it is billed.
 */
const addressOf = (generation: Generation): string => {
  const first = generation.data?.[0];
  if (first?.is_image_safe === false) {
    throw providerFailureOf('ideogram', 'refused', 'the picture was held back by the service');
  }
  if (first?.url === undefined || first.url === null || first.url === '') {
    throw providerFailureOf('ideogram', 'other', 'the generation holds no picture');
  }
  return first.url;
};

/** The failure of a generation the service ended as `failed`: it is never billed. */
const failedGeneration = (generation: Generation): AppError =>
  withDetails(
    providerFailureOf('ideogram', 'other', generation.failure_reason ?? 'the call failed'),
    {
      [NOT_CHARGED]: true,
    },
  );

/**
 * Reads the generation every {@link IDEOGRAM_POLL_MS} until it is completed: a read that fails is read again, a failed generation ends the
 * wait with its reason, and the wait ends at the deadline or the run's cancel. Answers the picture's address.
 */
const addressWhenDone = async (
  deps: IdeogramClientDeps,
  keyed: Keyed,
  id: string,
  run: RemoteRun,
): Promise<string> => {
  return pollUntilDone({
    provider: 'ideogram',
    ...deps,
    run,
    everyMs: IDEOGRAM_POLL_MS,
    withinMs: IDEOGRAM_RESULT_MS,
    read: (failed) => readGeneration(keyed, id, run, failed),
    settle: (generation) => {
      if (generation.status === 'completed') {
        return addressOf(generation);
      }
      if (generation.status === 'failed') {
        throw failedGeneration(generation);
      }
      return undefined;
    },
  });
};

/** The one paid POST of a call (asynchronous): the service's id of the generation, or the failure of the answer (a call it accepted but did not name may still be charged). */
const submit = async (keyed: Keyed, request: IdeogramRequest): Promise<string> => {
  const answer = await postOnce(keyed, {
    path: endpointOf(request.path),
    form: formOf(request, { async: 'true' }),
  });
  const submitted = SubmittedSchema.safeParse(answer.body);
  if (!submitted.success) {
    throw withDetails(
      providerFailureOf('ideogram', 'other', 'the answer to the call names no generation'),
      {
        [MAY_BE_CHARGED]: true,
      },
    );
  }
  return submitted.data.generation_id;
};

/**
 * Builds the client of Ideogram's API. The key goes in `Api-Key` of a request to the API's own address and nowhere else; a picture's
 * address is fetched with no key at all.
 */
export const makeIdeogramClient = (deps: IdeogramClientDeps): IdeogramClient => {
  const keyed = makeKeyed({
    ...deps,
    provider: 'ideogram',
    wire: 'ideogram',
    statusReasons: { 403: 'auth' },
  });
  return {
    draw: async (request, run) => {
      const quote = await quoteOf(keyed, request, run.signal);
      const id = await submit(keyed, request);
      run.onProgress({ phase: 'running', requestId: id });
      try {
        const url = await addressWhenDone(deps, keyed, id, run);
        return { requestId: id, base64: undefined, url, cost: quote.dollars };
      } catch (error) {
        throw afterAccepted('ideogram', error, id);
      }
    },
    picture: pictureReader('ideogram', deps),
    check: async (signal) => {
      await quoteOf(
        keyed,
        { path: KEY_CHECK_PATH, fields: { prompt: 'a' }, files: [] },
        signal,
        KEY_CHECK_MS,
      );
    },
  };
};
