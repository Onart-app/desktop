import type { HubCache, HubImageClient, HubRepoClient, HubRepoRaw } from '../../hub/index.ts';
import type { CivitaiModelRaw } from '../domain/civitai.ts';
import type { HeaderRead } from '../../loras/index.ts';
import type { Cached } from '../../hub/index.ts';
import type { HubCompatibility } from '@onart/contracts';

/**
 * The Hugging Face side for LoRAs (infra: `fetch` against huggingface.co, anonymous): the hub kit's calls
 * (`repo`, `readme`, `rate`), the picture call, and the three that are LoRA's own. The error words are the kit's
 * ({@link HubRepoClient}).
 */
export interface HubClient extends HubRepoClient, HubImageClient {
  /** Every LoRA repo whose `base_model:adapter:` is `baseModel` (all pages, at most 10), without sizes or hashes. */
  listAdapters(baseModel: string, signal?: AbortSignal): Promise<{ repos: HubRepoRaw[] }>;
  /** Every LoRA repo Hugging Face finds for `text` (3-60 characters; at most 3 pages), whatever base model it names. */
  search(text: string, signal?: AbortSignal): Promise<{ repos: HubRepoRaw[] }>;
  /** The JSON of a `.safetensors` file's header, read by HTTP Range (a few KB). */
  header(id: string, revision: string, path: string, signal?: AbortSignal): Promise<unknown>;
  /**
   * Civitai's LoRAs of these base names (`civitai/<model id>` repos), most downloaded first, narrowed by `query` when given; absent
   * where Civitai is not wired. Rows with no file the studio can offer are left out. A repo id of Civitai's goes to `repo` and
   * `readme` as any other; `header` is never asked of one (a file is not read before its key is stored).
   */
  listCivitai?(
    input: { bases: readonly string[]; query?: string },
    signal?: AbortSignal,
  ): Promise<{ repos: HubRepoRaw[] }>;
}

/**
 * Civitai's side (infra: `fetch` against civitai.com, the key as a bearer header when one is stored, never in an address). Every call may throw an
 * `AppError` with the hub's `details.reason` (see {@link HubRepoClient}): `offline`, `rate-limited` (a 429, with `retryAt`), `http`
 * (`details.status`), `gated` (a 401 or 403; `details.keySent` says a key went with the call), `format`.
 */
export interface CivitaiClient {
  /** Every model of these base names (cursor paging, at most 5 pages of 100), most downloaded first, the adult ones left out; `query` is Civitai's search. */
  list(
    input: { bases: readonly string[]; query?: string },
    signal?: AbortSignal,
  ): Promise<{ models: readonly CivitaiModelRaw[] }>;
  /** One model with its versions, files, hashes and pictures. */
  model(id: number, signal?: AbortSignal): Promise<CivitaiModelRaw>;
}

/** A hub file's fit for a model: the verdict of `judgeLora`, or `unchecked` before its header is read. */
export interface FileVerdict {
  compatibility: HubCompatibility;
  reason?: string;
}

/**
 * The verdicts of readable headers kept across restarts, by key (the list's {@link VerdictMemo} makes the key from the model,
 * the file's repo, path and LFS sha256, which is the file's etag). One record, bounded by the reader, cleared with the cache.
 */
export type StoredVerdicts = Readonly<Record<string, FileVerdict>>;

/** The part of the LoRA hub's cache that keeps verdicts (bounded, and cleared with `cache/hub`). */
export interface VerdictCache {
  /** The kept verdicts, or `undefined` when none are kept (a broken record reads as none). */
  verdicts(): Promise<Cached<StoredVerdicts> | undefined>;
  putVerdicts(record: Cached<StoredVerdicts>): Promise<void>;
}

/**
 * The LoRA hub's JSON cache: lists are by base-model id, headers are what `loras` reads from a safetensors header, and
 * the verdicts of those headers are kept so a restart judges only files it has not judged.
 */
export type LoraHubCache = HubCache<HubRepoRaw, HeaderRead> & VerdictCache;
