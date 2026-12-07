import type { SearchHit } from '../domain/bases.ts';
import type { RepoView } from '../domain/files.ts';
import type { IndexEntry } from '../domain/index-entry.ts';
import type { UiWorkflow } from '../domain/ui.ts';
import type { UnbuiltRow } from '../domain/unbuilt-row.ts';
import type {
  HubInstall,
  LocalPlace,
  LoraMatch,
  Manifest,
  StoredLocalFile,
  TemplateEntry,
} from '@onart/contracts';

/**
 * Where the records of the Hugging Face checkpoints the studio installed are kept (infra: `data/catalog/installs`, one file per model id).
 * A write is whole or it is not made: a failed one leaves the old record or none.
 */
export interface HubInstallStore {
  /** Every record that reads; a damaged file is skipped. */
  read(): Promise<readonly HubInstall[]>;
  /** Writes the record of model `id`, replacing the one it had. @throws {AppError} `INTERNAL` when it cannot be written. */
  put(id: string, record: HubInstall): Promise<void>;
  /** Ends the record of model `id`; none is no error. */
  remove(id: string): Promise<void>;
}

/** Reads one Hugging Face repo as the planner needs it (following a rename); infra implements it. */
export type RepoLookup = (id: string) => Promise<RepoView>;

/**
 * Searches Hugging Face for repos by a family's name (`FLUX.2 Dev`), most downloaded first; infra implements it. Rejects when Hugging Face
 * does not answer.
 */
export type FamilySearch = (family: string) => Promise<readonly SearchHit[]>;

/** The templates index at one moment: the wheel it was read from, its rows and the workflow of each. */
export interface TemplateIndex {
  /** The version of the templates package (`comfyui-workflow-templates-json`) the index came from. */
  readonly version: string;
  readonly entries: readonly IndexEntry[];
  /** The workflow file of a template and the sha256 of its bytes, or `undefined` when the package has none. */
  workflow(name: string): { readonly ui: UiWorkflow; readonly sha256: string } | undefined;
}

/**
 * Reads the templates index: the wheel from PyPI, its sha256 checked, cached with a bound; the last one serves offline. Rejects when
 * neither the network nor a cached one gives an index. Infra implements it.
 */
export type TemplateIndexSource = () => Promise<TemplateIndex>;

/** The LoRA match blocks read so far: `<id>/<graph hash>` → variant id → block. */
export type StoredMatches = Readonly<Record<string, Readonly<Record<string, LoraMatch>>>>;

/** What a refresh leaves behind: every entry the catalog built or kept, and the templates it could not build. */
export interface StoredCatalog {
  readonly entries: readonly TemplateEntry[];
  readonly unbuilt: readonly UnbuiltRow[];
  /** The version of the templates index the last build read; absent for a store never built (the shipped entries' pinned one then). */
  readonly indexVersion?: string;
  /** The ids that stay on an older version because their files are installed: id → the graph hash they serve. */
  readonly held?: Readonly<Record<string, string>>;
  /**
   * The ids the catalog does not serve: the engine cannot run them and no file of theirs is on this PC. Their files stay in the store, so
   * every refresh judges them again.
   */
  readonly withdrawn?: readonly string[];
  /** The name of the engine node list the rows were built on (a capture's id, or the app's own list); absent for a store built before it was told. */
  readonly nodeList?: string;
  /**
   * The LoRA match blocks read from the models' own installed files: `<id>/<graph hash>` → variant id → block. Written only
   * by `learnMatches`, kept beside the entries and dropped with the version they were read for.
   */
  readonly matches?: StoredMatches;
  /**
   * When the catalog was last built from the index (epoch ms): a refresh sets it on the catalog it commits, any other commit carries
   * the read value over unchanged. `EntryStore.read` falls back to the list file's mtime for a store written before it was kept;
   * `undefined` for a store never written.
   */
  readonly at?: number;
}

/**
 * The built entries on disk, one per id and graph hash (a frame keeps the graph it was made with). Infra implements it under the
 * data folder, with an owner and a bound.
 */
export interface EntryStore {
  /** Every version of every entry, and the templates not built at the last refresh. */
  read(): Promise<StoredCatalog>;
  /**
   * Stores `catalog` as the new state in one step: a failure leaves the store as it was. Versions of an id beyond the bound go,
   * oldest first, except those `keep` names.
   */
  commit(catalog: StoredCatalog, keep: (entry: TemplateEntry) => boolean): Promise<void>;
}

/**
 * Reads the JSON header of a safetensors file on Hugging Face (its tensors' names and shapes, a few KB by an HTTP `Range`) and nothing
 * of the weights. Infra implements it and keeps the answers by the file's `sha256`, since a header never changes for a hash. Rejects
 * when Hugging Face does not answer or the file has no readable header.
 */
export type FileHeaderReader = (file: {
  readonly repo: string;
  readonly revision: string;
  readonly path: string;
  readonly sha256: string;
}) => Promise<unknown>;

/**
 * The JSON header of the installed file of one variant of a model's own weights (a few KB, read-only, no GPU), or `undefined` when
 * that file is not whole on this PC. Rejects when the file is here but has no readable safetensors header. The server implements it
 * over the model roots.
 */
export type InstalledHeader = (
  manifest: Manifest,
  role: string,
  variant: string,
) => Promise<unknown>;

/** One model file a scan found below a model root's `checkpoints`, `diffusion_models` or `unet`. */
export interface FoundLocalFile {
  readonly root: string;
  readonly place: LocalPlace;
  /** The name the engine lists: relative to the folder, `\` between segments. */
  readonly file: string;
  readonly path: string;
  readonly bytes: number;
  readonly mtimeMs: number;
}

/**
 * Reads the model files of the user's own (infra: `makeLocalModelFiles`); strictly read-only. Each call may take long on a drive that
 * sleeps, so a caller never waits on one in a request's path.
 */
export interface LocalModelFiles {
  /** Every model file below `<root>/<place>`, any depth (the format is the name's); a missing folder holds none. Rejects when the root cannot answer. */
  list(root: string, place: LocalPlace): Promise<readonly FoundLocalFile[]>;
  /** The JSON header of a safetensors file (its first bytes only); rejects when the file has none. */
  header(path: string): Promise<unknown>;
  /** The first `bytes` of a file (fewer when it is shorter): the head of a GGUF, which holds its tensor infos. */
  head(path: string, bytes: number): Promise<Uint8Array>;
  /** The sha256 of the whole file (reads it once). */
  hash(path: string): Promise<string>;
}

/** Where the scan keeps what it found (infra: `data/cache/local-models.json`), replaced whole by each scan. */
export interface LocalModelStore {
  /** The files the last scan kept; none for a store never written or one that cannot be read. */
  read(): Promise<readonly StoredLocalFile[]>;
  write(files: readonly StoredLocalFile[]): Promise<void>;
}
