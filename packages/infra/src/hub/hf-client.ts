import { hubFailure } from './hf-errors.ts';
import { makeFileReaders } from './hf-files.ts';
import { makeGgufLister } from './hf-gguf.ts';
import { makeHfHttp } from './hf-http.ts';
import { makeAdapterLister, makeLoraSearcher } from './hf-list.ts';
import { makeModelLister } from './hf-models.ts';
import { makeOwnerReader } from './hf-owner.ts';
import { repoFromDetail } from './hf-schemas.ts';
import { checkedId, jsonOf } from './hf-urls.ts';

import type { OwnerReader } from './hf-owner.ts';
import type { HelperHubClient, HubClient, LlmHubClient } from '@onart/core';

/** What `makeHfClient` takes. Every option has a default for the real Hugging Face. */
export interface HfClientOptions {
  /** Node's `fetch`; tests pass their own. */
  fetch?: typeof fetch;
  /** The origin of the API and the resolver; `https://huggingface.co`. */
  baseUrl?: string;
  /** A read token for gated repos and higher limits; none is sent (the seam for later). */
  token?: () => string | undefined;
  /** One API call may take this long; 15 s. A picture gets four times as long. */
  timeoutMs?: number;
  /** Epoch ms, for retry times; `Date.now`. */
  now?: () => number;
}

/**
 * core's `HubClient` over Hugging Face's HTTP API, anonymous: the list of a base model's LoRA
 * repos (all pages, at most 10), one repo with sizes and LFS hashes, a README, a safetensors header by `Range`, a
 * picture. Answers are checked with Zod at the boundary; a broken list item is skipped. Failures are `AppError`s
 * whose `details.reason` is `offline`, `rate-limited` (`retryAt`, epoch ms), `http` (`status`), `gated`,
 * `too-large`, `format` or `cancelled`. Requests stay on `baseUrl`'s origin or Hugging Face hosts, hop by hop;
 * a repo id, commit or path that is not well formed is `INVALID_INPUT` before any request.

 * One instance is also core's `LlmHubClient`: `listGguf` (the GGUF lists), `rangeBytes` (a GGUF header
 * by `Range`) and a `repo` answer that carries `gguf` and `baseModel`; the server passes it to both hubs, so one
 * `rate()` view covers every call. It is also the helper catalog's `HelperHubClient` (`listModels`: repos by tag, author or search).
 */
export function makeHfClient(
  options: HfClientOptions = {},
): HubClient & LlmHubClient & HelperHubClient & OwnerReader {
  const settings = {
    fetch,
    baseUrl: 'https://huggingface.co',
    token: () => undefined,
    timeoutMs: 15_000,
    now: Date.now,
    ...options,
  };
  const baseUrl = settings.baseUrl.replace(/\/+$/, '');
  const http = makeHfHttp({ ...settings, baseUrl });
  return {
    listAdapters: makeAdapterLister(http, baseUrl),
    search: makeLoraSearcher(http, baseUrl),
    listGguf: makeGgufLister(http, baseUrl),
    listModels: makeModelLister(http, baseUrl),
    repo: async (id, signal) => {
      const repoId = checkedId(id);
      return http.run(
        async (call) => {
          const response = await call.get(`${baseUrl}/api/models/${repoId}?blobs=true`, {
            gatedOn401: true,
          });
          const repo = repoFromDetail(repoId, await jsonOf(response));
          if (repo === undefined) {
            throw hubFailure('format', `The Hugging Face answer for ${repoId} is not a repo`);
          }
          return repo;
        },
        { signal },
      );
    },
    ...makeFileReaders(http, baseUrl, settings.timeoutMs),
    ...makeOwnerReader(http, baseUrl),
    rate: () => http.rate(),
  };
}
