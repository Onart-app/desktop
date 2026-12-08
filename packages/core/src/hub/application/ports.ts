import type { HubRepoRaw } from '../domain/types.ts';
import type { PreviewSize } from '../../frames/index.ts';
import type { Doc, HubFileState } from '@onart/contracts';

/**
 * What every Hugging Face catalog needs of the client (infra: `fetch` against huggingface.co, anonymous). A catalog's own
 * client adds its list call and the read of a file header. Every call may throw an `AppError` whose `details.reason` is
 * one of: `offline` (network or timeout), `rate-limited` (`details.retryAt`, epoch ms), `http` (`details.status`), `gated`
 * (401/403 on a repo), `too-large` (a header or picture over its cap), `format` (an answer that is not what was asked for).
 * Each takes an optional `signal` that aborts the request.
 */
export interface HubRepoClient<R extends HubRepoRaw = HubRepoRaw> {
  /** One repo with its commit `sha` and each file's size and LFS sha256. */
  repo(id: string, signal?: AbortSignal): Promise<R>;
  /** The README at `revision`, or `null` when the repo has none. */
  readme(id: string, revision: string, signal?: AbortSignal): Promise<string | null>;
  /** What the last answers said about the rate limit: calls left, and when the window resets (epoch ms). */
  rate(): { remaining?: number; resetAt?: number };
}

/** The client call that fetches a picture, which {@link HubImageUseCase} serves. */
export interface HubImageClient {
  /** The bytes of a picture (at most 30 MB, on a Hugging Face host). */
  image(url: string, signal?: AbortSignal): Promise<Uint8Array>;
}

/** A cached answer with the time it was fetched (epoch ms). */
export interface Cached<T> {
  readonly at: number;
  readonly data: T;
}

/** A repo's cached detail: the repo call's answer and, once fetched, its description as a document. */
export interface CachedRepo<R extends HubRepoRaw = HubRepoRaw> {
  /** The repo call's answer: has `sha` and the files' sizes and hashes. */
  readonly repo: R;
  /**
   * The description of the repo as a normalized document (at most 20,000 characters of text); `doc` is empty when there is none. `revision`
   * is the key it is valid for, the catalog's rule ({@link DescriptionRule}): the commit, or the commit and a base model.
   */
  readonly readme?: { readonly revision: string; readonly doc: Doc };
}

/** The part of a catalog's cache that keeps lists by key: what the cached list load needs (a catalog whose rows are no repos keeps its own kind of list). */
export interface ListCache<R> {
  list(key: string): Promise<Cached<readonly R[]> | undefined>;
  putList(key: string, record: Cached<readonly R[]>): Promise<void>;
}

/**
 * The JSON cache of a catalog under `data/cache/hub/` (infra). A broken or missing record reads as `undefined`. Lists are
 * by the catalog's key (a base model, `catalog`, a search), details by repo id, headers by the file's sha256 (a header
 * never changes for a hash). `H` is what the catalog reads from a file's header.
 */
export interface HubCache<R extends HubRepoRaw = HubRepoRaw, H = unknown> extends ListCache<R> {
  repo(id: string): Promise<Cached<CachedRepo<R>> | undefined>;
  putRepo(id: string, record: Cached<CachedRepo<R>>): Promise<void>;
  /** The parsed header of the file with this sha256, or why it has none. */
  header(sha256: string): Promise<Cached<H> | undefined>;
  putHeader(sha256: string, record: Cached<H>): Promise<void>;
}

/** The formats a hub picture's magic bytes can name (the sniffer is infra's, `files/image-inspect.ts`). */
export type HubImageType = 'png' | 'jpeg' | 'webp';

/**
 * The hub picture files (infra: `data/cache/hub/images/`): the original as fetched, kept under a size cap
 * (least recently used goes first), and its WebP previews, which {@link ImageResizer} writes. The resizer works on
 * files, so the original is read by path and the finished preview lands at `previewTarget`.
 */
export interface HubImages {
  /** The finished preview of `key` at `size` px, or `null` when none was made. */
  readPreview(key: string, size: PreviewSize): Promise<Uint8Array | null>;
  /** Where the resizer is to write the preview of `key` at `size`. */
  previewTarget(key: string, size: PreviewSize): string;
  /**
   * The kept original: its file, bytes and sniffed `type` (`undefined` = not a PNG, JPEG or WebP). Counts as a use
   * (the least-recently-used sweep spares it longer). `null` when none is kept.
   */
  readOriginal(
    key: string,
  ): Promise<{ path: string; bytes: Uint8Array; type: HubImageType | undefined } | null>;
  /**
   * Keeps the original, naming the file by what its bytes are, then trims the oldest originals to the cap. The
   * file just put and every key in `busy` (a run is reading them) are never trimmed. `busy` may change while the trim runs, so the
   * trim reads it live, right before each delete.
   */
  putOriginal(
    key: string,
    bytes: Uint8Array,
    busy: ReadonlySet<string>,
  ): Promise<{ path: string; type: HubImageType | undefined }>;
}

/** How far the whole download of a repo is, as the queue states it: bytes read, bytes of every file queued in this run, and the percent. */
export interface HubRun {
  readonly received: number;
  readonly total: number;
  readonly percent: number;
}

/** What the download queue knows of a hub file that is not on disk yet (the server's chain; tests: a map). */
export interface HubDownloads {
  /** How far the whole download of a repo is, or `undefined` while none of its files is in the queue. A row says this figure as it is. */
  runOf(repo: string): HubRun | undefined;
  /** `queued` or `downloading` for a file in the queue, else `undefined`. */
  stateOf(
    repo: string,
    path: string,
  ): Extract<HubFileState, { state: 'queued' | 'downloading' }> | undefined;
}

/**
 * How a catalog lets a newer revision of an installed file take its path (the server wires it over the model deletes: the holding
 * folder and its undo). A file is only ever moved aside, and only when the studio can prove it downloaded it.
 */
export interface HubSwap {
  /**
   * Whether the installed file `name` may be replaced: nothing is moved.
   * @throws {AppError} `CONFLICT` (`outdated`: not the studio's download or another model needs it, `active-llm`, `busy`).
   */
  check(name: string): Promise<void>;
  /**
   * Moves the installed file `name` to the holding folder. `undo` puts it back (the new file could not be moved in); `sha256` is
   * the old file's hash, for the origin row that ends once the new file has landed.
   * @throws {AppError} As `check`.
   */
  hold(name: string): Promise<{ undo: () => Promise<void>; sha256?: string | undefined }>;
}

/** The model roots, in order; the first that is not read-only gets downloads (the server's `roots()`). */
export type ModelRoots = () => readonly { readonly path: string; readonly readOnly: boolean }[];

/** Who a Hugging Face picture belongs to: an organisation or a user. */
export type HubOwnerKind = 'organization' | 'user';

/** The client call that finds an owner's picture (infra: `GET /api/organizations|users/<name>/avatar`). */
export interface HubOwnerClient {
  /**
   * The address of the picture of the account `name` of this `kind`, as Hugging Face gives it (it may be the generated one, or
   * relative to huggingface.co), or `null` when there is no such account of that kind. The error words are {@link HubRepoClient}'s.
   */
  avatar(kind: HubOwnerKind, name: string, signal?: AbortSignal): Promise<string | null>;
}

/** The owners' picture addresses kept across restarts: per owner, when it was asked and what it answered (`null` = no picture). */
export type StoredOwners = Readonly<
  Record<string, { readonly at: number; readonly url: string | null }>
>;

/** The cache of {@link StoredOwners} (one record, bounded by the reader, cleared with `cache/hub`). */
export interface OwnerPictureCache {
  /** The kept book, or `undefined` when none is kept (a broken record reads as none). */
  read(): Promise<Cached<StoredOwners> | undefined>;
  write(record: Cached<StoredOwners>): Promise<void>;
}
