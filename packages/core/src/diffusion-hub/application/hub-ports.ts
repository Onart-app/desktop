import type { HubCache, HubRepoClient, HubRepoRaw } from '../../hub/index.ts';
import type { LocalRead } from '@onart/contracts';

// The ports of the Hugging Face door of «Моделі зображень». The studio's one Hugging Face client satisfies this and the other catalogs'
// ports at once, so one `rate()` view covers every call.

/**
 * The Hugging Face side for image models: the kit's calls (`repo`, `readme`, `rate`) and the three that are this catalog's own. The error
 * words are the kit's ({@link HubRepoClient}).
 */
export interface DiffusionHubClient extends HubRepoClient {
  /**
   * The repos Hugging Face lists for one `filter` tag (`text-to-image`, `base_model:finetune:<repo>`) or a `search` text, most downloaded
   * first, at most `limit`, with their card and file names but no sizes or hashes.
   */
  listModels(
    query: { filter?: string; search?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<{ repos: HubRepoRaw[] }>;
  /** The JSON of a `.safetensors` file's header at `revision`, by HTTP Range (a few KB). */
  header(id: string, revision: string, path: string, signal?: AbortSignal): Promise<unknown>;
  /** Bytes `from`..`to` (both inclusive) of a file at `revision` by HTTP Range: the head of a GGUF file. */
  rangeBytes(
    id: string,
    revision: string,
    path: string,
    from: number,
    to: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array>;
}

/**
 * The JSON cache under `data/cache/hub/diffusion` (infra). Lists are by key (`catalog`, or `search__<sha256(q)[:16]>`), details by repo
 * id, headers by the file's sha256 (what a file's header says of it never changes for a hash).
 */
export type DiffusionHubCache = HubCache<HubRepoRaw, LocalRead>;
