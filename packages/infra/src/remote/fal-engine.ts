import { performance } from 'node:perf_hooks';

import { AppError } from '@onart/contracts';

import { FAL_DEADLINE_MS, FAL_POLL_MS, providerFailure } from './fal-client.ts';
import { cancelled, withDetails } from './provider-wire.ts';
import { fileRemotePicture, makeRemoteEngine } from './remote-engine.ts';

import type { FalClient, FalQueued } from './fal-client.ts';
import type { RemoteCall, RemoteFiles, RemoteRun } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeFalEngine` needs. */
export interface FalEngineOptions extends RemoteFiles {
  readonly client: FalClient;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The clock of the deadline, in ms. */
  readonly now: () => number;
}

/**
 * Waits until the request is `COMPLETED`: polls its status every {@link FAL_POLL_MS}, until the deadline.
 * @throws {AppError} `PROVIDER_FAILED` `timeout` once the deadline passed, `CANCELLED` when `signal` aborts.
 */
const waitUntilCompleted = async (
  options: FalEngineOptions,
  queued: FalQueued,
  signal: AbortSignal,
): Promise<void> => {
  const deadline = options.now() + FAL_DEADLINE_MS;
  for (;;) {
    if ((await options.client.status(queued, signal)) === 'COMPLETED') {
      return;
    }
    if (options.now() >= deadline) {
      throw providerFailure('timeout');
    }
    await options.sleep(FAL_POLL_MS, signal);
  }
};

/**
 * Sends the submit and waits for its answer whatever happens to `signal`: a cancel never aborts it (the provider may have queued and
 * charged the call), it is acted on once the request id is known.
 */
const submitOnce = async (
  client: FalClient,
  job: RemoteCall,
  signal: AbortSignal,
): Promise<FalQueued> => {
  try {
    return await client.submit(job.endpoint, job.input);
  } catch (error) {
    throw signal.aborted ? cancelled() : error;
  }
};

/** A failure of the provider after the submit, with the provider's id for the call in its details, so the charge can be found. */
const withRequestId = (error: unknown, requestId: string): unknown =>
  error instanceof AppError && error.code === 'PROVIDER_FAILED'
    ? withDetails(error, { requestId })
    : error;

/**
 * One call to the provider: submit once, wait for the end, fetch the picture at once (its URL expires) and file it as a PNG in
 * the engine's folder. A cancel or a deadline asks the provider to drop the request; no failure repeats the submit.
 */
const runCall = async (options: FalEngineOptions, job: RemoteCall, run: RemoteRun) => {
  const { client } = options;
  const { signal, onProgress } = run;
  const started = performance.now();
  onProgress({ phase: 'running' });
  const queued = await submitOnce(client, job, signal);
  onProgress({ phase: 'running', requestId: queued.requestId });
  try {
    if (signal.aborted) {
      throw cancelled(); // a cancel that came during the submit: the call is queued and may be charged, so it is dropped now
    }
    await waitUntilCompleted(options, queued, signal);
    const output = await client.result(queued, signal);
    if (output.flagged) {
      throw providerFailure('refused', 'the provider flagged the picture');
    }
    const picture = await client.picture(output.url, signal);
    const filed = await fileRemotePicture({ ...options, provider: 'fal' }, job.jobId, picture);
    return {
      outputs: [filed],
      cachedNodes: [],
      durationMs: Math.round(performance.now() - started),
      used: {
        requestId: queued.requestId,
        ...(output.seed === undefined ? {} : { seed: output.seed }),
      },
    };
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof AppError &&
        error.code === 'PROVIDER_FAILED' &&
        error.details?.reason === 'timeout')
    ) {
      await client.cancel(queued);
    }
    throw signal.aborted ? cancelled() : withRequestId(error, queued.requestId);
  }
};

/** The engine of the models that run on fal's servers (the queue API); the shell every provider's engine shares is `makeRemoteEngine`. */
export const makeFalEngine = (options: FalEngineOptions): Engine =>
  makeRemoteEngine({
    provider: 'fal',
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    call: (job, run) => runCall(options, job, run),
  });
