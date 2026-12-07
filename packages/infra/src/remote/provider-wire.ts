import { setTimeout as delay } from 'node:timers/promises';

import {
  AppError,
  isRemoteProviderId,
  PROVIDER_MESSAGE_MAX,
  REMOTE_PROVIDER_FACTS,
  type ProviderFailureReason,
  type RemoteWire,
} from '@onart/contracts';
import { z } from 'zod';

/** How long one HTTP request to a provider may wait for an answer, unless the call names its own. */
const REQUEST_TIMEOUT_MS = 30_000;

/** How long one call that draws a picture may wait for its answer: the call is one request, so this is the deadline of a job. */
const PAID_CALL_MS = 10 * 60_000;

/** How often a read (status, result, picture, list) that could not reach the provider or got a 5xx is tried, the first try included. */
const READ_ATTEMPTS = 3;

/** The pause between two tries of a read. */
const READ_RETRY_MS = 500;

/** The name a provider is called by in the failure's text: its row's own name, else its id. */
const providerName = (provider: string): string =>
  isRemoteProviderId(provider) ? REMOTE_PROVIDER_FACTS[provider].name : provider;

const WORDS: Readonly<Record<ProviderFailureReason, string>> = {
  auth: 'did not accept the key',
  balance: 'has no credit left for the call',
  'rate-limit': 'is limiting the calls',
  refused: 'refused the picture',
  unreachable: 'cannot be reached',
  timeout: 'did not answer in time',
  interrupted: 'was cut off by a restart',
  redirected: 'sent the call to another address',
  other: 'failed the call',
};

/**
 * The failure of a call to a provider, as every door reads it: `PROVIDER_FAILED` with the provider, the reason and the provider's
 * own line (`message`, one line, never a field of the request). The key is in none of it.
 */
export const providerFailureOf = (
  provider: string,
  reason: ProviderFailureReason,
  message?: string,
  cause?: unknown,
): AppError =>
  new AppError('PROVIDER_FAILED', `${providerName(provider)} ${WORDS[reason]}`, {
    details: { provider, reason, ...(message === undefined ? {} : { message }) },
    ...(cause === undefined ? {} : { cause }),
  });

/** A failure of a call to a provider with more typed details (the HTTP status, the provider's id of the call, so a charge can be found). */
export const withDetails = (error: AppError, extra: Readonly<Record<string, unknown>>): AppError =>
  new AppError(error.code, error.message, {
    details: { ...error.details, ...extra },
    cause: error,
  });

/** The error of a job a person cancelled. */
export const cancelled = (): AppError => new AppError('CANCELLED', 'the job was cancelled');

/** The first line of a provider's message, cut to {@link PROVIDER_MESSAGE_MAX}, with the key (should it be echoed) blanked. */
export const oneLine = (text: string, key: string | undefined): string | undefined => {
  const line = (key === undefined || key === '' ? text : text.split(key).join('…'))
    .trim()
    .split(/\r?\n/)[0];
  if (line === undefined || line === '') {
    return undefined;
  }
  return line.length > PROVIDER_MESSAGE_MAX ? `${line.slice(0, PROVIDER_MESSAGE_MAX - 1)}…` : line;
};

/** Parses `text` as JSON; undefined for a body that is not (an HTML error page from a proxy). */
export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** What one HTTP exchange is given. */
export interface ExchangeCall {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  /** The caller's abort: ends the exchange as `CANCELLED`. */
  readonly signal: AbortSignal;
  readonly body?: unknown;
  /** A multipart body (a picture sent for an edit), instead of `body`'s JSON. */
  readonly form?: FormData;
  /** How long the exchange may wait for the answer; {@link REQUEST_TIMEOUT_MS} when absent. */
  readonly timeoutMs?: number;
  /** The reason a passed timeout stands for; `unreachable` when absent. */
  readonly onTimeout?: 'timeout';
  /** The key header's value, or none (a picture's CDN gets no key). */
  readonly authorization?: string | undefined;
  /** The name of the header the key rides in; `authorization` when absent. */
  readonly authHeader?: string;
  /** Further headers of the request (`Prefer`), beside the key's. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** Who an exchange is with and how it is carried. */
export interface ExchangeWire {
  readonly provider: string;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
}

/** What an exchange brought back: the status, the whole body and the headers. */
export interface Exchanged {
  readonly status: number;
  readonly bytes: Uint8Array;
  readonly headers: Headers;
}

/**
 * How a request follows a redirect: one that carries a key follows none (`manual`), so the key, the request's body and the reading of the
 * answer stay with the address the key belongs to; one with no key (a picture's CDN) follows it.
 */
const redirectOf = (keyed: boolean): 'manual' | 'follow' => (keyed ? 'manual' : 'follow');

/** Whether a status is a redirect: the answer a keyed request reads as a failure, never follows. */
const isRedirect = (status: number): boolean => status >= 300 && status < 400;

/** The host a redirect answer points at (its `Location`, read against the request's address), or `undefined` when it names none. */
const redirectHostOf = (url: string, headers: Headers): string | undefined => {
  const location = headers.get('location');
  try {
    return location === null ? undefined : new URL(location, url).host || undefined;
  } catch {
    return undefined; // a `Location` that is no address names no host; the failure stands without one
  }
};

/** The exchange's request and its answer read whole; a failure of the wire is its `PROVIDER_FAILED` (or `CANCELLED`). */
const send = async (wire: ExchangeWire, call: ExchangeCall): Promise<Exchanged> => {
  const headers: Record<string, string> = {
    ...call.headers,
    ...(call.authorization === undefined
      ? {}
      : { [call.authHeader ?? 'authorization']: call.authorization }),
    ...(call.body === undefined ? {} : { 'content-type': 'application/json' }),
  };
  const timeout = AbortSignal.timeout(call.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    const response = await wire.fetch(call.url, {
      method: call.method,
      headers,
      redirect: redirectOf(call.authorization !== undefined),
      ...(call.form === undefined
        ? call.body === undefined
          ? {}
          : { body: JSON.stringify(call.body) }
        : { body: call.form }),
      signal: AbortSignal.any([call.signal, timeout]),
    });
    return {
      status: response.status,
      bytes: new Uint8Array(await response.arrayBuffer()),
      headers: response.headers,
    };
  } catch (error) {
    if (call.signal.aborted) {
      throw cancelled();
    }
    const reason = timeout.aborted && call.onTimeout === 'timeout' ? 'timeout' : 'unreachable';
    throw providerFailureOf(wire.provider, reason, undefined, error);
  }
};

/**
 * One HTTP exchange: the answer, or the failure of the wire (`CANCELLED` for the caller's abort, the call's timeout reason, else
 * `unreachable`). Whatever the provider answers, it is read whole. A request that carries the key follows no redirect: a redirect
 * answer is `redirected` with the host it pointed at, and nothing is sent there.
 */
export const exchange = async (wire: ExchangeWire, call: ExchangeCall): Promise<Exchanged> => {
  const answer = await send(wire, call);
  if (call.authorization !== undefined && isRedirect(answer.status)) {
    const to = redirectHostOf(call.url, answer.headers);
    throw withDetails(
      providerFailureOf(wire.provider, 'redirected'),
      to === undefined ? {} : { to },
    );
  }
  return answer;
};

/** Whether an error is the provider being unreachable (no answer at all, or a 5xx): the one a read tries again. */
const isUnreachable = (error: unknown): boolean =>
  error instanceof AppError &&
  error.code === 'PROVIDER_FAILED' &&
  error.details?.reason === 'unreachable';

/** Runs a read, trying again after a pause when the provider could not be reached or answered 5xx (any other status is its word). */
export const readWithRetry = async <T>(
  sleep: (ms: number, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
  attempt: () => Promise<T>,
): Promise<T> => {
  for (let tries = 1; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (!isUnreachable(error) || tries >= READ_ATTEMPTS) {
        throw error;
      }
      await sleep(READ_RETRY_MS, signal);
    }
  }
};

/** The picture's bytes from the provider's CDN: with the key header's value only when the wire gives one, and only at an address of the same kind as the provider's own. */
export const fetchPicture = async (
  wire: ExchangeWire & { readonly baseUrl: string },
  url: string,
  signal: AbortSignal,
  authorization?: string,
): Promise<Uint8Array> => {
  if (new URL(url).protocol !== new URL(wire.baseUrl).protocol) {
    throw providerFailureOf(
      wire.provider,
      'other',
      'the picture is not at an address of the same kind',
    );
  }
  const answer = await exchange(wire, { method: 'GET', url, signal, authorization });
  if (answer.status !== 200) {
    throw providerFailureOf(wire.provider, answer.status >= 500 ? 'unreachable' : 'other');
  }
  return answer.bytes;
};

/** How each wire carries the key: the header's name and the scheme written before the key. */
const KEY_HEADERS: Readonly<
  Record<RemoteWire, { readonly header: string; readonly scheme: string }>
> = {
  fal: { header: 'authorization', scheme: 'Key' },
  openrouter: { header: 'authorization', scheme: 'Bearer' },
  'openai-images': { header: 'authorization', scheme: 'Bearer' },
  bfl: { header: 'x-key', scheme: '' },
  gemini: { header: 'x-goog-api-key', scheme: '' },
  runware: { header: 'authorization', scheme: 'Bearer' },
  replicate: { header: 'authorization', scheme: 'Bearer' },
  higgsfield: { header: 'authorization', scheme: 'Key' },
  ideogram: { header: 'api-key', scheme: '' },
};

/**
 * The provider's own error body: `{ error: { code, message } }`, the code a number (an HTTP status) or a word; `details` may carry a
 * word of the failure's cause (`reason`: Google's `API_KEY_INVALID` rides there under a plain 400).
 */
const ErrorBodySchema = z.looseObject({
  error: z.looseObject({
    code: z.union([z.number(), z.string()]).optional(),
    message: z.string().optional(),
    details: z.array(z.looseObject({ reason: z.string().optional() })).optional(),
  }),
});

/**
 * An error body with no `error` level: `{ code, message }`, `{ detail }` (a word, or a list of `{ msg }`) as a validation answer has it,
 * or `{ error }` a plain line.
 */
const FlatErrorSchema = z.looseObject({
  code: z.union([z.number(), z.string()]).optional(),
  message: z.string().optional(),
  detail: z.union([z.string(), z.array(z.looseObject({ msg: z.string() }))]).optional(),
  error: z.string().optional(),
  /** A list of the failed tasks (`{ errors: [{ code, message }] }`): the first one speaks for the answer. */
  errors: z
    .array(
      z.looseObject({
        code: z.union([z.number(), z.string()]).optional(),
        message: z.string().optional(),
      }),
    )
    .optional(),
});

/** An answer whose `errors` list stands where a result should: a failure the service answered under a 200 (no `data` beside it). */
const ErrorsAnswerSchema = z.looseObject({
  errors: z.array(z.unknown()).min(1),
  data: z.array(z.unknown()).optional(),
});

/** Whether an answer is only an `errors` list: the failure of a task answered under a 200. */
const isErrorsOnly = (body: unknown): boolean => {
  const answer = ErrorsAnswerSchema.safeParse(body).data;
  return answer !== undefined && (answer.data === undefined || answer.data.length === 0);
};

/** The provider's own line of an error body: its `message`, else its `detail`, else its plain `error`. */
const messageOf = (
  said: Pick<z.infer<typeof FlatErrorSchema>, 'message' | 'detail' | 'error'> | undefined,
) =>
  said?.message ??
  (typeof said?.detail === 'string' ? said.detail : said?.detail?.[0]?.msg) ??
  said?.error;

/** The reason an HTTP status stands for, by the providers' documented codes. */
const reasonOf = (status: number): ProviderFailureReason => {
  switch (status) {
    case 401:
      return 'auth';
    case 402:
      return 'balance';
    case 403:
      return 'refused';
    case 408:
      return 'timeout';
    case 429:
      return 'rate-limit';
    case 502:
    case 503:
      return 'unreachable';
    default:
      return 'other';
  }
};

/** The reasons a provider's own word for its failure stands for, which its status alone would misread (a quota answered 429, a moderation 400). */
const CODE_REASONS: Readonly<Record<string, ProviderFailureReason>> = {
  insufficient_quota: 'balance',
  billing_hard_limit_reached: 'balance',
  insufficient_credits: 'balance',
  content_policy_violation: 'refused',
  moderation_blocked: 'refused',
  API_KEY_INVALID: 'auth',
  invalidApiKey: 'auth',
};

/** The reason of a provider's own word for its failure: a string `code`, else the `reason` of one of the error's `details`. */
const reasonOfWord = (
  code: string | number | undefined,
  details: readonly { readonly reason?: string | undefined }[] | undefined,
): ProviderFailureReason | undefined => {
  const word = typeof code === 'string' ? code : details?.find((one) => one.reason)?.reason;
  return word === undefined ? undefined : CODE_REASONS[word];
};

/** The part of an error body that speaks: its nested `error`, else the first of its `errors`, else its own top level. */
const spokenIn = (body: unknown) => {
  const nested = ErrorBodySchema.safeParse(body).data?.error;
  const flat = FlatErrorSchema.safeParse(body).data;
  return { nested, said: nested ?? flat?.errors?.[0] ?? flat };
};

/** The failure an error body stands for: its own word, else its code (a 200 may carry one), else the HTTP status; the key blanked from its line. */
const failureOf = (
  wire: { readonly provider: string; readonly reasons: StatusReasons | undefined },
  status: number,
  body: unknown,
  key: string,
): AppError => {
  const { nested, said } = spokenIn(body);
  const code = Number(said?.code);
  const answered = Number.isInteger(code) && code >= 400 ? code : status;
  const named = reasonOfWord(said?.code, nested?.details);
  return withDetails(
    providerFailureOf(
      wire.provider,
      named ?? wire.reasons?.[answered] ?? reasonOf(answered),
      oneLine(messageOf(said) ?? '', key),
    ),
    { status: answered },
  );
};

/** The reasons a wire reads some HTTP statuses as where they differ from the shared reading (BFL's 403 is a refused key, not a refused picture). */
export type StatusReasons = Readonly<Partial<Record<number, ProviderFailureReason>>>;

/** Every 5xx status read as a service that cannot be reached: the reading of a wire whose servers answer any 5xx for a call that may be tried later. */
export const UNREACHABLE_ON_5XX: StatusReasons = Object.fromEntries(
  Array.from({ length: 100 }, (_, at) => [500 + at, 'unreachable']),
);

/** What a keyed wire is built from; every effect is injected so a test runs on a fake server. */
export interface KeyedWireDeps {
  readonly provider: string;
  readonly wire: RemoteWire;
  /** The API's address, without a trailing slash; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** The statuses this wire reads its own way; the shared reading holds for the rest. */
  readonly statusReasons?: StatusReasons;
}

/** One keyed request: the caller's abort, a JSON or multipart body, and whether the paid call's deadline holds. */
export interface KeyedOptions {
  readonly signal: AbortSignal;
  readonly body?: unknown;
  readonly form?: FormData;
  readonly deadline?: boolean;
  /** A shorter time than a request's own for a read the person waits on (a connection's check); its passing is `timeout`. */
  readonly timeoutMs?: number;
  /** Further headers of the request (`Prefer`), beside the key's. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** A call with the key to a URL on the provider's own origin; a failed status (or an error body) is turned into its `PROVIDER_FAILED`. */
export type Keyed = (
  method: 'GET' | 'POST',
  path: string,
  options: KeyedOptions,
) => Promise<{ readonly body: unknown; readonly headers: Headers }>;

/** Builds the keyed call of a wire: the key rides in the wire's header of a request to the provider's own address and nowhere else. */
export const makeKeyed =
  (deps: KeyedWireDeps): Keyed =>
  async (method, path, { signal, body, form, deadline, timeoutMs, headers }) => {
    const key = deps.key();
    if (key === undefined || key === '') {
      throw providerFailureOf(deps.provider, 'auth', 'no key is stored');
    }
    const { header, scheme } = KEY_HEADERS[deps.wire];
    const raw = await exchange(
      { provider: deps.provider, fetch: deps.fetch },
      {
        method,
        url: `${deps.baseUrl}${path}`,
        signal,
        ...(body === undefined ? {} : { body }),
        ...(form === undefined ? {} : { form }),
        headers,
        authorization: scheme === '' ? key : `${scheme} ${key}`,
        authHeader: header,
        ...(deadline === true
          ? { timeoutMs: PAID_CALL_MS, onTimeout: 'timeout' as const }
          : timeoutMs === undefined
            ? {}
            : { timeoutMs, onTimeout: 'timeout' as const }),
      },
    );
    const parsed = parseJson(new TextDecoder().decode(raw.bytes));
    if (
      raw.status < 200 ||
      raw.status >= 300 ||
      ErrorBodySchema.safeParse(parsed).success ||
      isErrorsOnly(parsed)
    ) {
      throw failureOf(
        { provider: deps.provider, reasons: deps.statusReasons },
        raw.status,
        parsed,
        key,
      );
    }
    return { body: parsed, headers: raw.headers };
  };

/** The detail of a failure after the service accepted the paid call (a success answer that holds no picture): it may have been charged. */
export const MAY_BE_CHARGED = 'mayBeCharged';

/** The detail of a failure that is certain to have cost nothing even where it has no HTTP status (a price quote that could not be read, a call the provider ended as failed). */
export const NOT_CHARGED = 'notCharged';

/** What a finished call that draws holds of its first picture. */
export interface DrawnPicture {
  /** The provider's id of the call (its `id`, or the header the wire names), when it gave one. */
  readonly requestId: string | undefined;
  /** The picture itself, base64 (`b64_json`). */
  readonly base64: string | undefined;
  /** Where the picture is when it came as an address (it expires after a day). */
  readonly url: string | undefined;
  /** What the provider settled the call at, in dollars, when its answer says; absent for a wire that does not. */
  readonly cost?: number | undefined;
  /** The seed the call was sent with when the wire may have changed it to fit the model (it is the frame's seed); absent: the job's own. */
  readonly seed?: number | undefined;
  /** Set when the call was cancelled yet could not be stopped and ran to its end: it is paid for, so its picture is filed and the job is not cancelled. */
  readonly keptAfterCancel?: true;
}

/** The request of a paid POST: a path on the provider's address and a JSON or multipart body. */
export interface PaidPost {
  readonly path: string;
  readonly body?: unknown;
  readonly form?: FormData;
  /** Further headers of the request (`Prefer`), beside the key's. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** The one paid POST of a call, sent once and never aborted by a cancel (only the call's own deadline of {@link PAID_CALL_MS} ends it). */
export const postOnce = (
  keyed: Keyed,
  request: PaidPost,
): Promise<{ readonly body: unknown; readonly headers: Headers }> =>
  keyed('POST', request.path, {
    signal: new AbortController().signal, // never aborted: only the call's own deadline ends it
    ...(request.body === undefined ? {} : { body: request.body }),
    ...(request.form === undefined ? {} : { form: request.form }),
    headers: request.headers,
    deadline: true,
  });

/** The real wait of an engine and a client: `ms` of the clock, ending at once as `CANCELLED` when `signal` aborts. */
export const systemSleep = async (ms: number, signal: AbortSignal): Promise<void> => {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    throw cancelled(); // the abort is the one way the wait ends early
  }
};
