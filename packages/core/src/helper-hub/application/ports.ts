import type { HelperEntry, LocalHelperFile } from '../domain/entry.ts';
import type { GitTreeRaw, OpenModelRaw } from '../domain/sources.ts';
import type { HubRepoClient, HubRepoRaw, ListCache } from '../../hub/index.ts';
import type { HelperKind } from '@onart/contracts';

// The ports of the helper-model catalog (infra implements them). The error words of every call are the kit's (`HubRepoClient`): `offline`,
// `rate-limited`, `http`, `gated`, `too-large`, `format`.

/** The Hugging Face side: the kit's repo call plus a list by tag, author or search and a safetensors header (one client instance does all). */
export interface HelperHubClient extends HubRepoClient {
  /** The repos Hugging Face lists for a `filter` tag, an `author` or a `search` text (sorted by downloads, at most `limit`), with the card and the file names but no sizes or hashes. */
  listModels(
    query: { filter?: string; author?: string; search?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<{ repos: HubRepoRaw[] }>;
  /** The JSON of a `.safetensors` file's header at `revision`, by HTTP Range (a few KB). */
  header(id: string, revision: string, path: string, signal?: AbortSignal): Promise<unknown>;
}

/** The two hosts the helper catalog reads beside Hugging Face, for a list only: OpenModelDB's model list and a GitHub repo's tree. */
export interface HelperWebClient {
  /** `openmodeldb.info/api/v1/models.json`: every model with its files, licence and architecture. */
  openModelDb(signal?: AbortSignal): Promise<readonly OpenModelRaw[]>;
  /** The root files of `<owner>/<repo>` at its default branch's commit, each with its size and git blob id. */
  githubTree(repo: string, signal?: AbortSignal): Promise<GitTreeRaw>;
}

/** The lists the sources gave, kept by source key (`openmodeldb`, `spandrel`, `birefnet`, `decoders`): the last list stays when a source cannot be reached. */
export type HelperCache = ListCache<HelperEntry>;

/** The weight files in the kinds' folders of the model roots (infra: a read-only walk). */
export interface HelperFolders {
  /** Every weight file of `kind` under `<root>/<folder>` of each root, the roots' order kept (the engine reads the first copy); the sha256 only where the hash cache already has it. */
  list(kind: HelperKind): Promise<readonly LocalHelperFile[]>;
  /**
   * The file at `file` under `<root>/<folder>` of the first root that holds it (one `stat` per root, no walk: the folder may be a
   * model folder the scan must not list), with the hash cache's sha256 when it has one; `undefined` when no root holds it.
   */
  find(kind: HelperKind, folder: string, file: string): Promise<LocalHelperFile | undefined>;
}

/** Where a downloaded file came from: kept by the file's sha256, so a renamed or moved copy is still ours, and a file with no row is «покладено вручну». */
export interface HelperOrigin {
  readonly sha256: string;
  readonly kind: HelperKind;
  /** The folder under the model root it was saved to: the kind's folder for a model of one file, the role's for a companion or a model of another folder. */
  readonly folder: string;
  /** The path under that folder it was saved to. */
  readonly file: string;
  readonly bytes: number;
  readonly source: HelperEntry['source'];
  /** The address it was fetched from. */
  readonly url: string;
}

/** The origins of downloaded helper files (infra: the `helper_origins` table). */
export interface HelperOriginStore {
  all(): readonly HelperOrigin[];
  put(origin: HelperOrigin): void;
  remove(sha256: string): void;
}
