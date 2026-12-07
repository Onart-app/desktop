import { AppError } from '@onart/contracts';
import { z } from 'zod';

import { drawOnce } from './paid-call-engine.ts';
import { pictureReader } from './picture-reader.ts';
import { makeKeyed, providerFailureOf } from './provider-wire.ts';
import { referenceMime } from './remote-references.ts';

import type { CloudCheck } from '@onart/contracts';
import type { DrawnPicture } from './provider-wire.ts';
import type { RemoteReference } from './remote-references.ts';

/** How long the check of a connection (`GET {address}/models`) may wait for the service: a person is waiting on the answer. */
const CLOUD_CHECK_MS = 15_000;

/** OpenAI's list shape: `{ data: [{ id }] }`. */
const ModelListSchema = z.looseObject({ data: z.array(z.looseObject({ id: z.string().min(1) })) });

/** What the client needs; every effect is injected so a test runs on a fake server. */
export interface OpenAiImagesClientDeps {
  /** The id of the service (`openai`, `together`, `recraft`): it names the provider in a failure. */
  readonly provider: string;
  /** The service's address up to the version (`https://api.openai.com/v1`); the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** The client of a service that speaks the OpenAI images shape (`Authorization: Bearer …`). */
export interface OpenAiImagesClient {
  /**
   * Draws one picture from a text (`POST {address}/images/generations`): the shared single paid POST (`drawOnce`), never retried.
   * @throws {AppError} `PROVIDER_FAILED`.
   */
  readonly generate: (input: Readonly<Record<string, unknown>>) => Promise<DrawnPicture>;
  /**
   * Draws one picture from a text and reference pictures (`POST {address}/images/edits`, multipart): the same single paid POST.
   * @throws {AppError} `PROVIDER_FAILED`.
   */
  readonly edit: (
    input: Readonly<Record<string, unknown>>,
    references: readonly RemoteReference[],
  ) => Promise<DrawnPicture>;
  /** The picture's bytes from an address the answer named, fetched without the key; a read, tried again when the service is unreachable. */
  readonly picture: (url: string, signal: AbortSignal) => Promise<Uint8Array>;
  /**
   * The models the service lists (`GET {address}/models`, within {@link CLOUD_CHECK_MS}), in its order; a 404 (or an answer that is not
   * a list) is `listed: false`. A key the service refuses (401 or 403) is `PROVIDER_FAILED` with the reason `auth`.
   * @throws {AppError} `PROVIDER_FAILED`.
   */
  readonly models: (signal: AbortSignal) => Promise<CloudCheck>;
}

/** The header the services answer the id of a call in. */
const REQUEST_ID_HEADER = 'x-request-id';

/** The multipart body of an edit: each field of the input as text, each reference as an `image[]` file. */
const editForm = (
  input: Readonly<Record<string, unknown>>,
  references: readonly RemoteReference[],
): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(input)) {
    form.append(name, String(value));
  }
  for (const reference of references) {
    const type = referenceMime(reference.name);
    form.append('image[]', new Blob([new Uint8Array(reference.bytes)], { type }), reference.name);
  }
  return form;
};

/**
 * Builds the client of a service on the OpenAI images wire. The key goes in `Authorization: Bearer` of a request to the service's own
 * address and nowhere else; a picture's address is fetched with no key at all.
 */
export const makeOpenAiImagesClient = (deps: OpenAiImagesClientDeps): OpenAiImagesClient => {
  const keyed = makeKeyed({ ...deps, wire: 'openai-images' });
  return {
    generate: (input) =>
      drawOnce(
        keyed,
        deps.provider,
        { path: '/images/generations', body: input },
        REQUEST_ID_HEADER,
      ),
    edit: (input, references) =>
      drawOnce(
        keyed,
        deps.provider,
        { path: '/images/edits', form: editForm(input, references) },
        REQUEST_ID_HEADER,
      ),
    picture: pictureReader(deps.provider, deps),
    models: async (signal) => {
      try {
        const answer = await keyed('GET', '/models', { signal, timeoutMs: CLOUD_CHECK_MS });
        const list = ModelListSchema.safeParse(answer.body);
        return {
          listed: list.success,
          models: list.success ? list.data.data.map((model) => model.id) : [],
        };
      } catch (error) {
        const status = error instanceof AppError ? error.details?.status : undefined;
        if (status === 404) {
          return { listed: false, models: [] };
        }
        // a service that forbids the list says so with a 403: for the person it is the key that did not fit
        throw status === 403 ? providerFailureOf(deps.provider, 'auth', undefined, error) : error;
      }
    },
  };
};
