import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { AppError } from '@onart/contracts';
import { z } from 'zod';

import {
  cancelled,
  MAY_BE_CHARGED,
  NOT_CHARGED,
  postOnce,
  providerFailureOf,
  withDetails,
} from './provider-wire.ts';
import { fileRemotePicture, makeRemoteEngine } from './remote-engine.ts';

import type { DrawnPicture, Keyed, PaidPost } from './provider-wire.ts';
import type { RemoteCall, RemoteFiles, RemoteRun } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makePaidCallEngine` needs: the provider, the one request that draws and the read of a picture the answer only named. */
export interface PaidCallEngineOptions extends RemoteFiles {
  /** The id of the connection whose models this engine runs; it is the engine's kind. */
  readonly provider: string;
  /**
   * Sends the job's one paid request (`drawOnce`), never twice. A wire that goes on waiting for its picture after the provider accepted
   * the call (BFL's polling) reads the run: it ends the wait by `signal` and reports the provider's id of the call as soon as it has it.
   */
  readonly draw: (call: RemoteCall, run: RemoteRun) => Promise<DrawnPicture>;
  /** The picture's bytes from the address the answer named, fetched with no key. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
}

/**
 * Whether a failed call may still have been charged: the provider never answered (its deadline passed, or the connection broke), so
 * nobody knows, or it answered with success yet no picture the studio can read. Any error answer is its word that nothing was made.
 */
const mayHaveBeenCharged = (error: unknown): boolean =>
  error instanceof AppError &&
  error.code === 'PROVIDER_FAILED' &&
  error.details?.[NOT_CHARGED] !== true &&
  (error.details?.[MAY_BE_CHARGED] === true ||
    (error.details?.status === undefined &&
      (error.details?.reason === 'timeout' || error.details?.reason === 'unreachable')));

/** The provider's id of a failed call when its answer named one, else the studio's own. */
const failedCallId = (error: unknown, ownId: string): string => {
  const named = error instanceof AppError ? error.details?.requestId : undefined;
  return typeof named === 'string' ? named : ownId;
};

/** What an answered call tells the job of itself: the provider's id of it, what it settled at and the seed it was sent with, each when the answer has one. */
const usedOf = (answered: DrawnPicture) => ({
  ...(answered.requestId === undefined ? {} : { requestId: answered.requestId }),
  ...(answered.cost === undefined ? {} : { cost: answered.cost }),
  ...(answered.seed === undefined ? {} : { seed: answered.seed }),
});

/** A failure after the provider answered, with the id of the call in its details, so the charge can be found. */
const withRequestId = (error: unknown, requestId: string | undefined): unknown =>
  requestId !== undefined && error instanceof AppError && error.code === 'PROVIDER_FAILED'
    ? withDetails(error, { requestId })
    : error;

const DrawnSchema = z.looseObject({
  id: z.string().min(1).max(200).optional(),
  data: z
    .array(
      z.looseObject({ url: z.string().min(1).optional(), b64_json: z.string().min(1).optional() }),
    )
    .min(1),
});

/**
 * The one paid POST of a job, shared by every wire that draws in a single request: sent once, never retried (a lost answer may still
 * have been charged) and never aborted by a cancel; it ends at the paid call's own deadline. A failure carries the HTTP status it answered
 * with in its details, none when no answer came.
 * @throws {AppError} `PROVIDER_FAILED`.
 */
export const drawOnce = async (
  keyed: Keyed,
  provider: string,
  request: PaidPost,
  requestIdHeader: string,
): Promise<DrawnPicture> => {
  const answer = await postOnce(keyed, request);
  const parsed = DrawnSchema.safeParse(answer.body);
  const first = parsed.data?.data[0];
  const headerId = answer.headers.get(requestIdHeader) ?? undefined;
  if (!parsed.success || first === undefined || (first.b64_json ?? first.url) === undefined) {
    // the service accepted the call and answered it: whatever it holds, the call may have been charged
    throw withDetails(providerFailureOf(provider, 'other', 'the answer holds no picture'), {
      [MAY_BE_CHARGED]: true,
      ...(headerId === undefined ? {} : { requestId: headerId }),
    });
  }
  return {
    requestId: parsed.data.id ?? headerId,
    base64: first.b64_json,
    url: first.url,
  };
};

/** A failure of a call that charges nothing (a price quote): a `PROVIDER_FAILED` is marked as not charged, whatever way it failed; any other error stands. */
export const asNotCharged = (error: unknown): never => {
  throw error instanceof AppError && error.code === 'PROVIDER_FAILED'
    ? withDetails(error, { [NOT_CHARGED]: true })
    : error;
};

/**
 * The answer to a paid call read by `schema`. An answer the service gave but that does not name what it made may still have been
 * charged, so it is typed as such.
 * @throws {AppError} `PROVIDER_FAILED` `other`, possibly charged.
 */
export const readAccepted = <Read>(
  provider: string,
  schema: z.ZodType<Read>,
  body: unknown,
  made: string,
): Read => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw withDetails(
      providerFailureOf(provider, 'other', `the answer to the call names no ${made}`),
      { [MAY_BE_CHARGED]: true },
    );
  }
  return parsed.data;
};

/**
 * A failure once the provider accepted the paid call: it may have been charged, and the provider's id of the call goes with it, unless
 * the provider itself ended the call as not charged. A cancel is typed as a failure of the call, which the engine turns back into the job's cancel.
 */
export const afterAccepted = (provider: string, error: unknown, id: string): unknown => {
  if (!(error instanceof AppError)) {
    return error;
  }
  if (error.code === 'PROVIDER_FAILED' && error.details?.[NOT_CHARGED] === true) {
    return error;
  }
  return error.code === 'PROVIDER_FAILED' || error.code === 'CANCELLED'
    ? withDetails(
        error.code === 'CANCELLED'
          ? providerFailureOf(provider, 'other', 'the call was cancelled while it ran')
          : error,
        { [MAY_BE_CHARGED]: true, requestId: id },
      )
    : error;
};

/** Whether a cancel that came during the call ends the job once the answer is here: not when the call could not be stopped and its picture is kept. */
const cancelsAfter = (run: RemoteRun, answered: DrawnPicture): boolean =>
  run.signal.aborted && answered.keptAfterCancel !== true;

/**
 * One call to the provider: one request that draws, never repeated by any failure. The call may be charged from the moment the request
 * leaves, so the studio's own id for it is reported first and the provider's replaces it once it answered (an id the provider did not
 * give stays the studio's own): the job's record holds one id for the call throughout. A refusal (an error answer, or nothing sent) is
 * reported as not charged, and a failure whose charge is unknown (no answer came) keeps the id. A cancel ends the job once the answer is here: the request itself is never aborted.
 */
const runCall = async (options: PaidCallEngineOptions, job: RemoteCall, run: RemoteRun) => {
  const started = performance.now();
  const ownId = `${options.provider}-${randomUUID()}`;
  // the call is recorded under the studio's own id before the request leaves, so a restart in flight still finds it as possibly charged
  run.onProgress({ phase: 'running', requestId: ownId });
  let answered: DrawnPicture;
  try {
    answered = await options.draw(job, run);
  } catch (error) {
    run.onProgress(
      mayHaveBeenCharged(error)
        ? { phase: 'running', requestId: failedCallId(error, ownId) }
        : { phase: 'running', notCharged: true },
    );
    throw run.signal.aborted ? cancelled() : error;
  }
  run.onProgress({ phase: 'running', requestId: answered.requestId ?? ownId });
  try {
    if (cancelsAfter(run, answered)) {
      throw cancelled(); // a cancel that came during the call: it was drawn and may be charged, so the job ends here
    }
    const bytes =
      answered.base64 === undefined
        ? await options.picture(
            answered.url ?? '',
            answered.keptAfterCancel === true ? new AbortController().signal : run.signal,
          )
        : Buffer.from(answered.base64, 'base64');
    const filed = await fileRemotePicture(options, job.jobId, bytes);
    return {
      outputs: [filed],
      cachedNodes: [],
      durationMs: Math.round(performance.now() - started),
      used: usedOf(answered),
    };
  } catch (error) {
    throw cancelsAfter(run, answered) ? cancelled() : withRequestId(error, answered.requestId);
  }
};

/** The engine of a provider whose models draw in one request (OpenRouter's images, the services on the OpenAI images wire); the shell every provider's engine shares is `makeRemoteEngine`. */
export const makePaidCallEngine = (options: PaidCallEngineOptions): Engine =>
  makeRemoteEngine({
    provider: options.provider,
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    call: (job, run) => runCall(options, job, run),
  });

/** The client of a provider that goes on waiting for its picture after it accepted the call: it reads the run, and its picture is an address. */
export interface RunClient<Request> {
  readonly draw: (request: Request, run: RemoteRun) => Promise<DrawnPicture>;
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
}

/** The engine of such a provider (BFL's polling, Ideogram's generations): `requestOf` turns a job into the client's request, and the client draws it. */
export const makeRunClientEngine = <Request>(
  provider: string,
  options: RemoteFiles & { readonly client: RunClient<Request> },
  requestOf: (call: RemoteCall) => Promise<Request>,
): Engine =>
  makePaidCallEngine({
    provider,
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    draw: async (call, run) => options.client.draw(await requestOf(call), run),
    picture: options.client.picture,
  });
