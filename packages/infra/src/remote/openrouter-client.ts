import { z } from 'zod';

import { drawOnce } from './paid-call-engine.ts';
import { pictureReader } from './picture-reader.ts';
import { makeKeyed, providerFailureOf, readWithRetry } from './provider-wire.ts';

import type { DrawnPicture } from './provider-wire.ts';

/** OpenRouter's API (`https://openrouter.ai`): the one address the real client uses, with the user's key. */
export const OPENROUTER_URL = 'https://openrouter.ai';

/** What the client needs; every effect is injected so a test runs on a fake server and a fake clock. */
export interface OpenRouterClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** The client of OpenRouter's image API (`Authorization: Bearer …`). */
export interface OpenRouterClient {
  /**
   * Draws one picture (`POST /api/v1/images`): the shared single paid POST (`drawOnce`), never retried. A failure carries the HTTP status
   * it answered with in its details, none when no answer came.
   * @throws {AppError} `PROVIDER_FAILED`.
   */
  readonly generate: (input: Readonly<Record<string, unknown>>) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named, fetched without the key; a read, tried again when the provider is unreachable. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /** The image models the provider lists (`GET /api/v1/images/models`), each as the provider wrote it. @throws {AppError} `PROVIDER_FAILED`. */
  readonly models: (signal: AbortSignal) => Promise<unknown[]>;
  /** One model's endpoints with their prices (`GET /api/v1/images/models/{id}/endpoints`), as the provider wrote them. @throws {AppError} `PROVIDER_FAILED`. */
  readonly endpoints: (model: string, signal: AbortSignal) => Promise<unknown>;
}

const ListSchema = z.looseObject({ data: z.array(z.unknown()) });

/** The path of a model's own pages: each part of its id (`author/slug`) encoded, the slash kept. */
const modelPath = (model: string): string => model.split('/').map(encodeURIComponent).join('/');

/**
 * Builds the client of OpenRouter's image API. The key goes in `Authorization: Bearer` of a request to the provider's own address and
 * nowhere else; a picture's address is fetched with no key at all.
 */
export const makeOpenRouterClient = (deps: OpenRouterClientDeps): OpenRouterClient => {
  const keyed = makeKeyed({ ...deps, provider: 'openrouter', wire: 'openrouter' });
  const read = async (path: string, signal: AbortSignal): Promise<unknown> =>
    readWithRetry(deps.sleep, signal, async () => (await keyed('GET', path, { signal })).body);
  return {
    generate: (input) =>
      drawOnce(keyed, 'openrouter', { path: '/api/v1/images', body: input }, 'x-generation-id'),
    picture: pictureReader('openrouter', deps),
    models: async (signal) => {
      const parsed = ListSchema.safeParse(await read('/api/v1/images/models', signal));
      if (!parsed.success) {
        throw providerFailureOf(
          'openrouter',
          'other',
          'the list of models is not in a shape the studio reads',
        );
      }
      return parsed.data.data;
    },
    endpoints: (model, signal) =>
      read(`/api/v1/images/models/${modelPath(model)}/endpoints`, signal),
  };
};
