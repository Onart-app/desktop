import type { HashRecord } from '../../loras/index.ts';
import type { GgufFile } from '../domain/leftovers.ts';

/** A model root the catalog looks in: ours (writable) or another tool's (read-only). */
export interface ModelRoot {
  readonly path: string;
  /** Not ours (Comfy Desktop's models): only read, never written. */
  readonly readOnly: boolean;
}

/** A file `ModelFiles.locate` found. */
export interface FoundModelFile {
  /** The subfolder of the root it lies in: the one asked for, or an alias of it the engine reads too. */
  readonly folder: string;
  readonly path: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

/** Reads model files (infra: `makeModelFiles`); strictly read-only. */
export interface ModelFiles {
  /** The file the engine would read as `<root>/<folder>/<name>` (the folder or an alias of it), or `undefined` when there is none. */
  locate(root: string, folder: string, name: string): Promise<FoundModelFile | undefined>;
  /** The sha256 of the whole file (reads it once). */
  hash(path: string): Promise<string>;
}

/** A `.part` found by {@link PartFiles.scan}: where it lies below the scanned folder and what it holds. */
export interface FoundPart {
  /** Path below the scanned folder, `/` between the segments, without the `.part` suffix. */
  readonly path: string;
  readonly sizeBytes: number;
}

/**
 * The `.part` files of unfinished downloads in a model root (infra: `makePartFiles`). It touches nothing but a regular file named
 * `<name>.part`: a link, a folder or any other file is neither read nor deleted. The caller passes the folder and name of the
 * file the `.part` was for; the `.part` suffix is the port's.
 */
export interface PartFiles {
  /** The size of `<root>/<folder>/<name>.part`, or `undefined` when no regular file lies there. */
  size(root: string, folder: string, name: string): Promise<number | undefined>;
  /** Every `.part` below `<root>/<folder>` (a limited depth and count; a missing folder holds none). */
  scan(root: string, folder: string): Promise<FoundPart[]>;
  /** Deletes `<root>/<folder>/<name>.part`; whether it was there. */
  remove(root: string, folder: string, name: string): Promise<boolean>;
}

/**
 * The finished `.gguf` files of the download root, to find the parts of a split download that never became a model. `remove` (infra: `makeFinishedFiles`) touches
 * nothing but a regular file below the root.
 */
export interface SplitSetFiles {
  /** Every `.gguf` of the studio's models folder that lies in `root`, whoever put it there (a set is whole by all of them), with the repo of the ones the studio downloaded. */
  list(root: string): Promise<readonly GgufFile[]>;
  /** Deletes the regular file `<root>/<folder>/<name>`; whether it was there. */
  remove(root: string, folder: string, name: string): Promise<boolean>;
}

/** Where the catalog keeps hashes between runs, by lower-cased path (the LoRA hash file's shape). */
export interface ModelHashCache {
  load(): Promise<Readonly<Record<string, HashRecord>>>;
  save(records: Readonly<Record<string, HashRecord>>): Promise<void>;
}
