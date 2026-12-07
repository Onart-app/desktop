import { setTimeout as sleepFor } from 'node:timers/promises';

import { AppError } from '@onart/contracts';

import { makeCivitaiHttp } from './civitai-http.ts';
import { itemsOf, modelFromJson, nextCursorOf } from './civitai-schemas.ts';
import { hubFailure } from './hf-errors.ts';

import type { CivitaiClient, CivitaiModelRaw } from '@onart/core';

/** What `makeCivitaiClient` takes. Every option has a default for the real Civitai. */
export interface CivitaiClientOptions {
  /** Node's `fetch`; tests pass their own. */
  fetch?: typeof fetch;
  /** The origin of the API; `https://civitai.com`. */
  baseUrl?: string;
  /** The key the user stored, read at each request (a key stored or removed is in force at once); none sends none. */
  key?: () => string | undefined;
  /** One call may take this long; 30 s (a page of a hundred models with their descriptions is large). */
  timeoutMs?: number;
  /** Epoch ms, for retry times; `Date.now`. */
  now?: () => number;
  /** Waits for a 429's `Retry-After`; a timer by default, a test's fake clock otherwise. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** Pages of a list that are followed, at most. */
const MAX_PAGES = 5;
/** Models asked per page: Civitai's most. */
const PAGE_SIZE = 100;

const defaults = {
  fetch,
  baseUrl: 'https://civitai.com',
  key: (): string | undefined => undefined,
  timeoutMs: 30_000,
  now: Date.now,
  sleep: async (ms: number, signal: AbortSignal): Promise<void> => {
    await sleepFor(ms, undefined, { signal });
  },
};

/** The first page's query: the LoRAs of these base names, most downloaded first, the adult ones left out. */
function listQuery(
  input: { bases: readonly string[]; query?: string },
  cursor: string | undefined,
): URLSearchParams {
  const query = new URLSearchParams({ types: 'LORA' });
  for (const base of input.bases) {
    query.append('baseModels', base);
  }
  query.set('sort', 'Most Downloaded');
  query.set('nsfw', 'false');
  query.set('limit', String(PAGE_SIZE));
  if (input.query !== undefined && input.query !== '') {
    query.set('query', input.query);
  }
  if (cursor !== undefined) {
    query.set('cursor', cursor);
  }
  return query;
}

/**
 * core's `CivitaiClient` over Civitai's public API: the list of a family's LoRAs (cursor paging, at most 5 pages of 100, most
 * downloaded first, the adult ones left out; `query` is Civitai's own search) and one model with its versions, files, hashes and pictures. The key,
 * when one is stored, travels as `Authorization: Bearer` to the API's origin only; it is never in a URL, a log or an error. Answers are checked with Zod
 * at the boundary and a broken list item is skipped. A 429 is waited out (its `Retry-After` honoured) and asked again before it is reported.
 * Failures are `AppError`s whose `details.reason` is `offline`, `rate-limited` (`retryAt`), `http` (`status`), `gated` (`keySent`), `format` or `cancelled`.
 * A model that is gone or archived is a 404 (`http`).
 */
export function makeCivitaiClient(options: CivitaiClientOptions = {}): CivitaiClient {
  const settings = { ...defaults, ...options };
  const http = makeCivitaiHttp(settings);

  return {
    list: async (input, signal) => {
      const models = new Map<number, CivitaiModelRaw>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const body = await http.getJson('/api/v1/models', listQuery(input, cursor), { signal });
        const items = itemsOf(body);
        if (items === undefined) {
          throw hubFailure('format', 'The Civitai list is not a list of models');
        }
        for (const item of items) {
          const model = modelFromJson(item, settings.now());
          if (model !== undefined && !models.has(model.id)) {
            models.set(model.id, model);
          }
        }
        cursor = nextCursorOf(body);
        if (cursor === undefined) {
          break;
        }
      }
      return { models: [...models.values()] };
    },
    model: async (id, signal) => {
      if (!Number.isSafeInteger(id) || id <= 0) {
        throw new AppError('INVALID_INPUT', `${String(id)} is not a Civitai model id`);
      }
      const body = await http.getJson(`/api/v1/models/${String(id)}`, new URLSearchParams(), {
        signal,
      });
      const model = modelFromJson(body, settings.now());
      if (model === undefined) {
        throw hubFailure('format', `The Civitai answer for model ${String(id)} is not a LoRA`);
      }
      return model;
    },
  };
}
