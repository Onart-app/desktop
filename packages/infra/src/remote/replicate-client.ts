import { AppError } from '@onart/contracts';
import { z } from 'zod';

import { afterAccepted } from './paid-call-engine.ts';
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

import type { DrawnPicture, Keyed, StatusReasons } from './provider-wire.ts';
import type { RemoteRun } from './remote-engine.ts';

/** Replicate's API (`https://api.replicate.com`): the one address the real client uses, with the user's token. */
export const REPLICATE_URL = 'https://api.replicate.com';

/** How long the service holds the paid POST open for a finished prediction (`Prefer: wait`, its own longest, in seconds). */
const SYNC_WAIT_SECONDS = 60;

/** The pause between two reads of a prediction. */
const REPLICATE_POLL_MS = 1500;

/** How long a call waits for its picture, from the paid POST to the end. */
const REPLICATE_RESULT_MS = 10 * 60_000;

/** How many reads of a prediction in a row may fail before the call is given up: one that fails is read again. */
const REPLICATE_POLL_FAILURES = 5;

/** How long the check of a token may wait for the service: a person is waiting on the answer. */
const KEY_CHECK_MS = 15_000;

/** The host Replicate serves its output files from; the token goes to it (and its subdomains) with a picture's read, to no other host. */
const FILE_HOST = 'replicate.delivery';

/** The reasons this wire reads statuses as: a refused token is also a 403, and any 5xx is a service that cannot be reached. */
const STATUS_REASONS: StatusReasons = {
  403: 'auth',
  ...UNREACHABLE_ON_5XX,
};

/** One call to an official model: its `<owner>/<name>` and the input its schema names. */
export interface ReplicateRequest {
  readonly model: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** The client of Replicate's API (`Authorization: Bearer …`). */
export interface ReplicateClient {
  /**
   * Draws one picture: one prediction POST asked to wait for its end (`Prefer: wait`), never retried and never aborted by a cancel; a
   * prediction still running is read at its own address until it ends. A cancel (or the deadline) posts the prediction's cancel address.
   * The provider's id of the call is reported to `run` as soon as the POST is answered, and a failure after that is typed as possibly
   * charged, except a prediction the service ended as failed or aborted (never billed). The picture is answered as its address.
   * @throws {AppError} `PROVIDER_FAILED`: `auth` for a refused token (401), `balance` (402), `rate-limit` (429), `other` with the service's own
   * line (404, 422, a failed prediction), `unreachable` (5xx, no answer), `timeout` for a prediction that never started or the deadline.
   */
  readonly draw: (request: ReplicateRequest, run: RemoteRun) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named; the token rides along to Replicate's own file host alone. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * Asks the service about the token (`GET /v1/account`, free, within a short time): it resolves for a token the service accepts.
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a token the service refuses (401 or 403).
   */
  readonly check: (signal: AbortSignal) => Promise<void>;
}

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface ReplicateClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The token, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The clock of the deadline, in ms. */
  readonly now: () => number;
}

const PredictionSchema = z.looseObject({
  id: z.string().min(1).max(200),
  status: z.string(),
  output: z.unknown().optional(),
  error: z.string().nullish(),
  urls: z.looseObject({ get: z.string().nullish(), cancel: z.string().nullish() }).nullish(),
});
type Prediction = z.infer<typeof PredictionSchema>;

/** A picture of an output: an address, or an object that names a file. */
const PictureSchema = z.union([z.string().min(1), z.looseObject({ file: z.string().min(1) })]);

/** The address of the first picture of an output (a string, a list of strings, or of objects naming a file). */
const addressOf = (output: unknown): string | undefined => {
  const first = PictureSchema.safeParse(Array.isArray(output) ? output[0] : output).data;
  return typeof first === 'string' ? first : first?.file;
};

/** The path of a model's predictions: `owner` and `name` each as one path segment. */
const predictionsPath = (model: string): string =>
  `/v1/models/${model.split('/').map(encodeURIComponent).join('/')}/predictions`;

/**
 * What a prediction holds once it has ended: the picture's address when it succeeded, `undefined` while it runs, a throw for any other
 * end. A prediction that failed or never started was not billed; one that succeeded with no picture may have been.
 */
const settle = (prediction: Prediction, key: string | undefined): string | undefined => {
  switch (prediction.status) {
    case 'succeeded': {
      const url = addressOf(prediction.output);
      if (url === undefined) {
        throw withDetails(
          providerFailureOf('replicate', 'other', 'the prediction holds no picture'),
          { [MAY_BE_CHARGED]: true },
        );
      }
      return url;
    }
    case 'failed':
      throw withDetails(
        providerFailureOf(
          'replicate',
          'other',
          oneLine(prediction.error ?? 'the prediction failed', key),
        ),
        { [NOT_CHARGED]: true },
      );
    case 'aborted':
      throw withDetails(providerFailureOf('replicate', 'timeout'), { [NOT_CHARGED]: true });
    case 'canceled':
      throw withDetails(providerFailureOf('replicate', 'other', 'the prediction was cancelled'), {
        [NOT_CHARGED]: true,
      });
    default:
      return undefined;
  }
};

/** Whether the studio ends the call itself, so the prediction must be told to stop: the run was cancelled, or the deadline passed. */
const endedByUs = (error: unknown, run: RemoteRun): boolean =>
  run.signal.aborted ||
  (error instanceof AppError &&
    error.details?.reason === 'timeout' &&
    error.details[NOT_CHARGED] !== true);

/**
 * Reads the prediction every {@link REPLICATE_POLL_MS} until it ends: a read that fails is read again, a failed prediction ends the wait
 * with Replicate's own line, and the wait ends at the deadline or the run's cancel. Answers the picture's address.
 */
const addressWhenDone = (
  deps: ReplicateClientDeps,
  keyed: Keyed,
  first: Prediction,
  run: RemoteRun,
): Promise<string> =>
  pollUntilDone({
    provider: 'replicate',
    ...deps,
    run,
    everyMs: REPLICATE_POLL_MS,
    withinMs: REPLICATE_RESULT_MS,
    read: (failed) =>
      readPolled(
        {
          keyed,
          run,
          path: pathOn(
            first.urls?.get,
            deps.baseUrl,
            `/v1/predictions/${encodeURIComponent(first.id)}`,
          ),
          parse: (body) => PredictionSchema.safeParse(body).data,
          failures: REPLICATE_POLL_FAILURES,
        },
        failed,
      ),
    settle: (prediction) => settle(prediction, deps.key()),
  });

/** Asks a prediction to stop (its `urls.cancel`); the call is over for the studio already, so whatever the answer is changes nothing. */
const cancelPrediction = async (
  deps: ReplicateClientDeps,
  keyed: Keyed,
  prediction: Prediction,
): Promise<void> => {
  await postCancel(
    keyed,
    pathOn(
      prediction.urls?.cancel,
      deps.baseUrl,
      `/v1/predictions/${encodeURIComponent(prediction.id)}/cancel`,
    ),
  );
};

/** The token's value for a picture's address: only Replicate's own file host (and the API's own address) gets it. */
const fileAuthorization =
  (deps: ReplicateClientDeps) =>
  (url: string): string | undefined => {
    const key = deps.key();
    if (key === undefined || key === '' || !URL.canParse(url)) {
      return undefined;
    }
    const { hostname } = new URL(url);
    const ours =
      hostname === FILE_HOST ||
      hostname.endsWith(`.${FILE_HOST}`) ||
      hostname === new URL(deps.baseUrl).hostname;
    return ours ? `Bearer ${key}` : undefined;
  };

/**
 * Builds the client of Replicate's API. The token goes in the `Authorization` header of a request to the API's own address and to the
 * file host of its pictures, and nowhere else.
 */
export const makeReplicateClient = (deps: ReplicateClientDeps): ReplicateClient => {
  const keyed = makeKeyed({
    ...deps,
    provider: 'replicate',
    wire: 'replicate',
    statusReasons: STATUS_REASONS,
  });
  return {
    draw: async ({ model, input }, run) => {
      const seed = typeof input.seed === 'number' ? input.seed : undefined;
      const answer = await postOnce(keyed, {
        path: predictionsPath(model),
        body: { input },
        headers: { prefer: `wait=${String(SYNC_WAIT_SECONDS)}` },
      });
      const first = PredictionSchema.safeParse(answer.body);
      if (!first.success) {
        throw withDetails(
          providerFailureOf('replicate', 'other', 'the answer to the call names no prediction'),
          { [MAY_BE_CHARGED]: true },
        );
      }
      const prediction = first.data;
      run.onProgress({ phase: 'running', requestId: prediction.id });
      try {
        const url =
          settle(prediction, deps.key()) ?? (await addressWhenDone(deps, keyed, prediction, run));
        return { requestId: prediction.id, base64: undefined, url, seed };
      } catch (error) {
        if (endedByUs(error, run)) {
          await cancelPrediction(deps, keyed, prediction);
        }
        throw afterAccepted('replicate', error, prediction.id);
      }
    },
    picture: pictureReader('replicate', { ...deps, authorization: fileAuthorization(deps) }),
    check: async (signal) => {
      await keyed('GET', '/v1/account', { signal, timeoutMs: KEY_CHECK_MS });
    },
  };
};
