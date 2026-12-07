import { makeRunClientEngine } from './paid-call-engine.ts';

import type { HiggsfieldClient, HiggsfieldRequest } from './higgsfield-client.ts';
import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeHiggsfieldEngine` needs. */
export interface HiggsfieldEngineOptions extends RemoteFiles {
  readonly client: HiggsfieldClient;
}

/** The request a job sends: the model's path (the endpoint), the adapter's input as the body, and what is left of the monthly limit. */
const requestOf = (call: RemoteCall): Promise<HiggsfieldRequest> =>
  Promise.resolve({ path: call.endpoint, body: call.input, spendLeft: call.spendLeft });

/**
 * The engine of Higgsfield's models: the price of a call is quoted first, then one POST a frame, the request read until it ends, the
 * picture fetched at once and filed as a PNG (`makeRunClientEngine`).
 */
export const makeHiggsfieldEngine = (options: HiggsfieldEngineOptions): Engine =>
  makeRunClientEngine('higgsfield', options, requestOf);
