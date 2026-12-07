import { AppError, roundMoney } from '@onart/contracts';
import { z } from 'zod';

import { pictureReader } from './picture-reader.ts';
import { pollUntilDone } from './polled-call.ts';
import { makeKeyed, MAY_BE_CHARGED, providerFailureOf, withDetails } from './provider-wire.ts';

import type { DrawnPicture, Keyed } from './provider-wire.ts';
import type { RemoteRun } from './remote-engine.ts';

/** Black Forest Labs' API (`https://api.bfl.ai`): the one address the real client uses, with the user's key. */
export const BFL_URL = 'https://api.bfl.ai';

/** The pause between two reads of a request's result. */
const BFL_POLL_MS = 1000;

/** How long a call waits for its picture, from the submit to the end (the sample's address lives 10 minutes, so no call waits longer). */
const BFL_RESULT_MS = 10 * 60_000;

/** How many reads of a result in a row may fail before the call is given up: one that fails is read again, a provider that stays down is not waited on. */
const BFL_POLL_FAILURES = 5;

/** How long the check of a key (`GET /v1/credits`) may wait for the service: a person is waiting on the answer. */
const CREDITS_CHECK_MS = 15_000;

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface BflClientDeps {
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

/** One call to a FLUX endpoint: its name (`flux-2-pro`) and the JSON body it takes, the pictures already base64. */
export interface BflRequest {
  readonly endpoint: string;
  readonly body: Readonly<Record<string, unknown>>;
}

/** The client of Black Forest Labs' API (`x-key: …`). */
export interface BflClient {
  /**
   * Draws one picture: the one POST (never retried, never aborted by a cancel), then the result read until it is `Ready`. The provider's
   * id of the call is reported to `run` as soon as the POST is answered; a failure after that is typed as possibly charged. A picture is
   * answered as its address, which the engine fetches at once (it lives 10 minutes).
   * @throws {AppError} `PROVIDER_FAILED`: `refused` for a moderated call, `balance` for no credit (402), `auth` for a refused key.
   */
  readonly draw: (request: BflRequest, run: RemoteRun) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named, fetched without the key; a read, tried again when the service is unreachable. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * The credits the key's account holds (`GET /v1/credits`, within a short time): the check of a key.
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a key the service refuses (401 or 403).
   */
  readonly credits: (signal: AbortSignal) => Promise<number>;
}

/** What one credit is worth, in dollars (the provider's own unit of its prices and of the `cost` its answers carry). */
const DOLLARS_PER_CREDIT = 0.01;

const SubmittedSchema = z.looseObject({
  id: z.string().min(1).max(200),
  polling_url: z.string().min(1).optional(),
  cost: z.number().nonnegative().nullish(),
});
type Submitted = z.infer<typeof SubmittedSchema>;
const ResultSchema = z.looseObject({
  status: z.string(),
  progress: z.number().nullish(),
  cost: z.number().nonnegative().nullish(),
  result: z.looseObject({ sample: z.string().min(1).optional() }).nullish(),
});
type Result = z.infer<typeof ResultSchema>;
const CreditsSchema = z.looseObject({ credits: z.number() });

/** The statuses of a result that mean the call is still being made. */
const WAITING = new Set(['Pending', 'Reasoning', 'Generating']);
/** The statuses that mean the provider's filter stopped the call. */
const MODERATED = new Set(['Request Moderated', 'Content Moderated', 'No Card Generated']);

/** The path a result is read at: the `polling_url` the submit answered when it stands on the API's own origin (the key never goes elsewhere), else `get_result`. */
const pollPathOf = (baseUrl: string, submitted: Submitted): string => {
  const named =
    submitted.polling_url === undefined ? undefined : new URL(submitted.polling_url, baseUrl);
  return named?.origin === new URL(baseUrl).origin
    ? `${named.pathname}${named.search}`
    : `/v1/get_result?id=${encodeURIComponent(submitted.id)}`;
};

/** The failure a result's status stands for; none while the call is made or ready. */
const endOf = (status: string): AppError | undefined => {
  if (status === 'Ready' || WAITING.has(status)) {
    return undefined;
  }
  return MODERATED.has(status)
    ? providerFailureOf('bfl', 'refused', 'the provider moderated the call')
    : providerFailureOf('bfl', 'other', `the call ended as “${status}”`);
};

/** A failure once the provider accepted the call: it may have been charged, and the provider's id of the call goes with it. A cancel is the same failure, which the engine turns back into the job's cancel. */
const afterAccepted = (error: unknown, id: string): unknown =>
  error instanceof AppError && (error.code === 'PROVIDER_FAILED' || error.code === 'CANCELLED')
    ? withDetails(
        error.code === 'CANCELLED'
          ? providerFailureOf('bfl', 'other', 'the call was cancelled while it ran')
          : error,
        { [MAY_BE_CHARGED]: true, requestId: id },
      )
    : error;

/** One read of the result: `undefined` for a read that failed or that holds no result (read again), an error once too many failed in a row or the call was cancelled. */
const readResult = async (
  keyed: Keyed,
  path: string,
  run: RemoteRun,
  failed: number,
): Promise<Result | undefined> => {
  try {
    const answer = await keyed('GET', path, { signal: run.signal });
    return ResultSchema.safeParse(answer.body).data;
  } catch (error) {
    if (run.signal.aborted || failed + 1 >= BFL_POLL_FAILURES) {
      throw error;
    }
    return undefined;
  }
};

/** Reports the result's progress as the job's. */
const reportProgress = (run: RemoteRun, id: string, result: Result): void => {
  if (typeof result.progress === 'number') {
    run.onProgress({
      phase: 'running',
      requestId: id,
      step: Math.round(result.progress * 100),
      steps: 100,
    });
  }
};

/** The sample's address and the credits a ready result settled the call at (when it says), or the failure of a result with no picture. */
const readySample = (result: Result): { sample: string; credits: number | undefined } => {
  const sample = result.result?.sample;
  if (sample === undefined) {
    throw providerFailureOf('bfl', 'other', 'the result holds no picture');
  }
  return { sample, credits: result.cost ?? undefined };
};

/**
 * Reads the result every {@link BFL_POLL_MS} until the sample is ready: a read that fails is read again, a moderated or failed call ends
 * the wait with its failure, and the wait ends at the deadline or the run's cancel. Answers the sample's address and the credits the
 * ready result settled the call at, when it says.
 */
const sampleOf = async (
  deps: BflClientDeps,
  keyed: Keyed,
  submitted: Submitted,
  run: RemoteRun,
): Promise<{ readonly sample: string; readonly credits: number | undefined }> => {
  const path = pollPathOf(deps.baseUrl, submitted);
  return pollUntilDone({
    provider: 'bfl',
    ...deps,
    run,
    everyMs: BFL_POLL_MS,
    withinMs: BFL_RESULT_MS,
    read: (failed) => readResult(keyed, path, run, failed),
    settle: (result) => {
      if (result.status === 'Ready') {
        return readySample(result);
      }
      const ended = endOf(result.status);
      if (ended !== undefined) {
        throw ended;
      }
      reportProgress(run, submitted.id, result);
      return undefined;
    },
  });
};

/** The one POST of a call: the provider's id of it, or the failure of the answer (a call it accepted but did not name may still be charged). */
const submit = async (keyed: Keyed, request: BflRequest): Promise<Submitted> => {
  const answer = await keyed('POST', `/v1/${request.endpoint}`, {
    signal: new AbortController().signal, // never aborted: only the request's own timeout ends it
    body: request.body,
  });
  const submitted = SubmittedSchema.safeParse(answer.body);
  if (!submitted.success) {
    throw withDetails(
      providerFailureOf('bfl', 'other', 'the answer to the call names no request'),
      {
        [MAY_BE_CHARGED]: true,
      },
    );
  }
  return submitted.data;
};

/**
 * Builds the client of Black Forest Labs' API. The key goes in `x-key` of a request to the API's own address and nowhere else; a
 * picture's address is fetched with no key at all.
 */
export const makeBflClient = (deps: BflClientDeps): BflClient => {
  const keyed = makeKeyed({
    ...deps,
    provider: 'bfl',
    wire: 'bfl',
    statusReasons: { 403: 'auth' },
  });
  return {
    draw: async (request, run) => {
      const submitted = await submit(keyed, request);
      run.onProgress({ phase: 'running', requestId: submitted.id });
      try {
        const { sample, credits } = await sampleOf(deps, keyed, submitted, run);
        // the settled cost of the ready result stands over the one the submit announced
        const settled = credits ?? submitted.cost ?? undefined;
        return {
          requestId: submitted.id,
          base64: undefined,
          url: sample,
          ...(settled === undefined ? {} : { cost: roundMoney(settled * DOLLARS_PER_CREDIT) }),
        };
      } catch (error) {
        throw afterAccepted(error, submitted.id);
      }
    },
    picture: pictureReader('bfl', deps),
    credits: async (signal) => {
      const answer = await keyed('GET', '/v1/credits', { signal, timeoutMs: CREDITS_CHECK_MS });
      const parsed = CreditsSchema.safeParse(answer.body);
      if (!parsed.success) {
        throw providerFailureOf('bfl', 'other', 'the answer holds no credits');
      }
      return parsed.data.credits;
    },
  };
};
