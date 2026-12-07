import { randomUUID } from 'node:crypto';

import { roundMoney } from '@onart/contracts';
import { z } from 'zod';

import { pictureReader } from './picture-reader.ts';
import {
  makeKeyed,
  MAY_BE_CHARGED,
  postOnce,
  providerFailureOf,
  withDetails,
} from './provider-wire.ts';

import type { DrawnPicture } from './provider-wire.ts';

/** Runware's API (`https://api.runware.ai`): the one address the real client uses, with the user's key. */
export const RUNWARE_URL = 'https://api.runware.ai';

/** The one path every task is posted to, as an array of tasks. */
const TASKS_PATH = '/v1';

/** How long the check of a key may wait for the service: a person is waiting on the answer. */
const KEY_CHECK_MS = 15_000;

/** What the client needs; every effect is injected so a test runs on a fake server. */
export interface RunwareClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error, never in a URL. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts (the pause between two tries of a picture's read). */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** One call to a model: the fields of its `imageInference` task that are the job's own (the model, the prompt, the size, the seed, the references). */
export interface RunwareRequest {
  readonly task: Readonly<Record<string, unknown>>;
}

/** The client of Runware's task API (`Authorization: Bearer …`). */
export interface RunwareClient {
  /**
   * Draws one picture: the one POST of an `imageInference` task with the picture's delivery in the same answer, never retried and never
   * aborted by a cancel. The picture is answered as its address, which the engine fetches at once.
   * @throws {AppError} `PROVIDER_FAILED`: `balance` for no credit (402), `auth` for a refused key, `rate-limit` for 429, `other` for an answer with no picture.
   */
  readonly draw: (request: RunwareRequest) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named, fetched without the key; a read, tried again when the service is unreachable. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * Asks the service about the key (an `authentication` task, within a short time): it resolves for a key the service accepts.
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a key the service refuses (401 or 403).
   */
  readonly check: (signal: AbortSignal) => Promise<void>;
}

const AnswerSchema = z.looseObject({
  data: z
    .array(
      z.looseObject({
        taskUUID: z.string().optional(),
        imageURL: z.string().min(1).optional(),
        cost: z.number().nonnegative().nullish(),
      }),
    )
    .optional(),
});

/** The fields every drawing task carries besides the job's: one picture, as a PNG, with its cost and its delivery in the answer. */
const TASK_FIELDS = {
  taskType: 'imageInference',
  deliveryMethod: 'sync',
  includeCost: true,
  numberResults: 1,
  outputFormat: 'PNG',
} as const;

/**
 * Builds the client of Runware's API. The key goes in the `Authorization` header of a request to the API's own address and nowhere else
 * (the `authentication` task of a key check also holds it, in the body of that one request); a picture's address is fetched with no key.
 */
export const makeRunwareClient = (deps: RunwareClientDeps): RunwareClient => {
  const keyed = makeKeyed({
    ...deps,
    provider: 'runware',
    wire: 'runware',
    statusReasons: { 403: 'auth' },
  });
  return {
    draw: async ({ task }) => {
      const taskUUID = randomUUID();
      const answer = await postOnce(keyed, {
        path: TASKS_PATH,
        body: [{ ...task, ...TASK_FIELDS, taskUUID }],
      });
      const drawn = AnswerSchema.safeParse(answer.body).data?.data?.find(
        (one) => one.imageURL !== undefined,
      );
      if (drawn?.imageURL === undefined) {
        // the service accepted the task and answered it: whatever it holds, the call may have been charged
        throw withDetails(providerFailureOf('runware', 'other', 'the answer holds no picture'), {
          [MAY_BE_CHARGED]: true,
          requestId: taskUUID,
        });
      }
      return {
        requestId: taskUUID,
        base64: undefined,
        url: drawn.imageURL,
        ...(drawn.cost === undefined || drawn.cost === null
          ? {}
          : { cost: roundMoney(drawn.cost) }),
      };
    },
    picture: pictureReader('runware', deps),
    check: async (signal) => {
      await keyed('POST', TASKS_PATH, {
        signal,
        timeoutMs: KEY_CHECK_MS,
        body: [{ taskType: 'authentication', apiKey: deps.key() ?? '' }],
      });
    },
  };
};
