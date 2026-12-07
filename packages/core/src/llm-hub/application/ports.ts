import type { CachedRepo, HubCache, HubRepoClient, HubRepoRaw } from '../../hub/index.ts';
import type { GgufHeader, LlmInstalled } from '@onart/contracts';

// The ports of the module behind the «LLM» catalog. One Hugging Face
// client instance satisfies both this module's {@link LlmHubClient} and `core/lora-hub`'s `HubClient`; the JSON cache
// is the hub kit's for GGUF facts.

/**
 * A Hugging Face model repo as the LLM hub reads it: the hub kit's {@link HubRepoRaw} plus what the GGUF list expands
 * (`gguf`, `cardData.base_model`). A plain type that never leaves the server; infra parses the API's JSON into it.
 */
export interface LlmRepoRaw extends HubRepoRaw {
  /** `gguf.*` of the model API: the architecture and context length the repo's main file declares. */
  readonly gguf?: {
    readonly architecture?: string;
    readonly contextLength?: number;
    readonly totalParams?: number;
  };
  /** `cardData.base_model`: the model this repo quantises, whose README is the better description. */
  readonly baseModel?: string;
}

/**
 * The Hugging Face side for GGUF models (infra: `fetch`, anonymous): the hub kit's calls (`repo`, `readme`, `rate`) and the
 * two that are the LLM catalog's own. The error words are the kit's ({@link HubRepoClient}).
 */
export interface LlmHubClient extends HubRepoClient<LlmRepoRaw> {
  /**
   * GGUF repos of one `author`, of every author for a wide `search`, or, with neither, of all Hugging Face: the model API
   * with `filter=gguf` for the text-generation, image-text-to-text and any-to-any tags, merged, sorted by downloads,
   * paged (at most 5 pages per tag, or as many as hold `limit` repos). `limit` is the window of the most downloaded
   * repos kept, and a list of all Hugging Face needs one. Without sizes or hashes of the files.
   */
  listGguf(
    query: { author?: string; search?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<{ repos: LlmRepoRaw[] }>;
  /** Bytes `from`..`to` (both inclusive) of a file at `revision` by HTTP Range: a GGUF header is the first 64 KiB. */
  rangeBytes(
    id: string,
    revision: string,
    path: string,
    from: number,
    to: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array>;
}

/** A repo's cached detail: the repo call's answer and, once fetched, its description as plain text. */
export type LlmCachedRepo = CachedRepo<LlmRepoRaw>;

/**
 * The JSON cache under `data/cache/hub/llm/` (infra). Lists are by key (`catalog`, or `search__<sha256(q)[:16]>`), details
 * by repo id, headers by the file's sha256 (a header never changes for a hash).
 */
export type LlmHubCache = HubCache<LlmRepoRaw, GgufHeader>;

/** A `.gguf` file on this PC as the catalog needs to know it. */
export interface LlmInstalledFile {
  /** The installed id: the path under the `llm` folder, `/` separators (`hf/unsloth/Qwen3.5-4B-GGUF/Qwen3.5-4B-Q6_K.gguf`). */
  readonly id: string;
  readonly bytes: number;
  /** A vision projector, as the catalog read it (the header, else the name). */
  readonly projector?: true;
  /** The file's sha256 once it is known (hashing runs in the background); absent before. */
  readonly sha256?: string;
  /** The Hugging Face repo recorded as its origin, when it has one. */
  readonly repo?: string;
  /** The sha256 of the projector its origin records as the pair of this model. */
  readonly pairSha256?: string;
  /** The file name of the projector picked for this model, when it picked one. */
  readonly picked?: string;
}

/** The `.gguf` files on this PC (the server joins `llm-runtime`'s scan with its hashes and origins). */
export interface LlmInstalledSource {
  list(): Promise<readonly LlmInstalledFile[]>;
}

/** The models on this PC as the installed list shows them (`llm-runtime`'s catalog): the list adds the ones no repo claims as its `local` rows. */
export interface LlmInstalledModels {
  list(): Promise<readonly LlmInstalled[]>;
}
