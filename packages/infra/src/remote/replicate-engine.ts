import { makeRunClientEngine } from './paid-call-engine.ts';

import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { ReplicateClient, ReplicateRequest } from './replicate-client.ts';
import type { Engine } from '@onart/core';

/** What `makeReplicateEngine` needs. */
export interface ReplicateEngineOptions extends RemoteFiles {
  readonly client: ReplicateClient;
}

/** The request a job sends: the model (the endpoint, `<owner>/<name>`) and the adapter's input as it stands. */
const requestOf = (call: RemoteCall): Promise<ReplicateRequest> =>
  Promise.resolve({ model: call.endpoint, input: call.input });

/**
 * The engine of Replicate's models: one prediction POST a frame asked to wait for its end, the prediction read until it ends when it did
 * not, the picture fetched at once and filed as a PNG (`makeRunClientEngine`).
 */
export const makeReplicateEngine = (options: ReplicateEngineOptions): Engine =>
  makeRunClientEngine('replicate', options, requestOf);
