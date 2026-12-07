/** One `.safetensors` file found under a LoRA folder. */
export interface LoraFile {
  /** Path relative to its folder with `\` separators: what a request and ComfyUI's loader call it. */
  readonly name: string;
  /** Absolute Windows path. */
  readonly path: string;
  readonly sizeBytes: number;
  /** Last write time, ms since the epoch. */
  readonly mtimeMs: number;
  /** Which of the scanned folders holds it (0 = first). */
  readonly folder: number;
}

/**
 * The read-only file side of the catalog (infra). Model folders are never written: these three
 * calls only list, read a header and read the whole file once to hash it.
 */
export interface LoraFiles {
  /**
   * Every `.safetensors` file under each folder, subfolders included. A folder that does not
   * exist holds nothing. Files in unreadable subfolders are left out.
   */
  scan(folders: readonly string[]): Promise<readonly LoraFile[]>;
  /**
   * The JSON of the file's safetensors header, unchecked.
   * @throws {AppError} with a human message when the file is not safetensors or cannot be read.
   */
  readHeader(path: string): Promise<unknown>;
  /** The file's sha256 as lowercase hex; reads all of it. Rejects with an `AbortError` when `signal` aborts. */
  hash(path: string, signal?: AbortSignal): Promise<string>;
}

/** A remembered hash: valid while the file keeps its size and modification time. */
export interface HashRecord {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

/** Where the catalog keeps hashes between runs (infra: `data/cache/loras.json`), by lower-cased path. */
export interface LoraHashCache {
  load(): Promise<Readonly<Record<string, HashRecord>>>;
  save(records: Readonly<Record<string, HashRecord>>): Promise<void>;
}

/** The user's trigger words per LoRA name (infra: SQLite). Synchronous like the repositories. */
export interface LoraTriggerStore {
  /** Every stored entry: catalog name → words. */
  all(): ReadonlyMap<string, readonly string[]>;
  /** Stores `words` for `name`; replaces what was there. */
  set(name: string, words: readonly string[]): void;
  /** Forgets `name`'s words, so the file's own metadata shows again. */
  clear(name: string): void;
}

/** Opens a folder in the desktop's file manager (infra: Explorer; tests: a recorder). */
export interface FolderOpener {
  /** @throws {AppError} `NOT_FOUND` when the folder does not exist. */
  open(path: string): Promise<void>;
}

/**
 * Where a catalog file was downloaded from, plus what the studio learnt about it then. Stored by the file's sha256, so a renamed or moved copy keeps it. Declared here, not in
 * `lora-hub`, because the catalog consumes it and `lora-hub` already depends on `loras`.
 */
export interface LoraOrigin {
  readonly sha256: string;
  /** The Hugging Face repo, `<owner>/<repo>`. */
  readonly repo: string;
  /** The 40-hex commit the file was pinned to. */
  readonly revision: string;
  /** The file's path inside the repo. */
  readonly path: string;
  /** The repo's name: the label the panel shows for a file of this repo. */
  readonly label: string;
  /** Trigger words derived from the card, README or widget examples (never the file's own header). */
  readonly triggerWords: readonly string[];
  /** Which of those it was; null when `triggerWords` is empty. */
  readonly triggerSource: 'card' | 'readme' | 'examples' | null;
  readonly license?: string;
  readonly nsfw: boolean;
  readonly kind: 'image' | 'edit';
  /** Epoch ms. */
  readonly downloadedAt: number;
  /**
   * What the card said at download time. Written by `put` only; `get` and `all` never carry it, so a
   * catalog scan does not load every README: read it with {@link LoraOriginStore.card}.
   */
  readonly card?: LoraCard;
}

/** The card text kept beside an origin: the README as plain text of the pinned commit, and the card's example prompts. */
export interface LoraCard {
  /** At most {@link CARD_README_MAX} characters; `''` is no card. */
  readonly readme: string;
  /** The widget example prompts, as the hub carries them. */
  readonly examples: readonly string[];
}

/** The longest README the studio keeps beside an origin, in characters. */
export const CARD_README_MAX = 12_000;

/** The origins of downloaded LoRAs (infra: SQLite `lora_origins`). Synchronous like the repositories. */
export interface LoraOriginStore {
  /** The origin of the file with this sha256, or `undefined`. */
  get(sha256: string): LoraOrigin | undefined;
  /** Every stored origin. */
  all(): readonly LoraOrigin[];
  /** Stores `origin` (and its `card`, when it carries one); replaces the one with the same sha256. */
  put(origin: LoraOrigin): void;
  /** The card kept for the file with this sha256, or `undefined` when none was kept (an older download or no README). */
  card(sha256: string): LoraCard | undefined;
  /** Forgets the origin (and its card) of the file with this sha256 (its file was deleted for good); no row is no error. */
  remove(sha256: string): void;
}
