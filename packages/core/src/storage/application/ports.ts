import type { PlaceSpec } from '../domain/usage.ts';
import type { StorageFree, StorageOwner } from '@onart/contracts';

/** What a walk of a folder found. */
export interface WalkResult {
  /** The bytes of the plain files counted. */
  readonly bytes: number;
  /** How many files they are. */
  readonly files: number;
  /** The walk reached the end of the folder; `false`: it passed its time bound, and the figures are what was counted so far. */
  readonly complete: boolean;
}

/** How a walk is bounded. */
export interface WalkOptions {
  /** Stops the walk, rejecting. */
  readonly signal: AbortSignal;
  /** The time the walk may take; past it the result so far comes back, marked not complete. */
  readonly budgetMs: number;
  /** Folders inside the one walked that it does not enter: another place counts them, so no byte is counted twice. */
  readonly skip?: readonly string[] | undefined;
}

/**
 * Counts the files under a folder (infra: node:fs), read-only: a link is not followed. It runs off the GPU lane and never on the
 * request path; the count of a folder that takes too long is cut at its time bound, never reported as zero.
 */
export interface DiskWalker {
  /** The files under `folder`, or `undefined` when it is not there or cannot be read (it has no figure). */
  walk(folder: string, options: WalkOptions): Promise<WalkResult | undefined>;
}

/** The room on a drive, as the OS says it. */
export interface DriveRoom {
  readonly totalBytes: number;
  readonly freeBytes: number;
}

/** Reads the room of the drive that holds a folder (infra: the free-space probe). */
export interface DriveProbe {
  /** The room on the drive of `path`, asked of the nearest folder at or above it that exists; `undefined` when no drive answers. */
  read(path: string): Promise<DriveRoom | undefined>;
}

/**
 * The places the studio keeps or reads, listed afresh at every count: the server builds them from the settings and the studio's own
 * layout (never a literal path in core), so a folder moved or a project added is followed.
 */
export type PlaceList = () => Promise<readonly PlaceSpec[]>;

/**
 * One model file the catalogs know, as the server reads it from the deletion inventory: where it lies, how many bytes it holds
 * (measured on disk by the catalog's scan), whose it is and the delete that takes it.
 */
export interface ModelFileRow {
  readonly key: string;
  /** What the file is called: its name without the extension. */
  readonly label: string;
  /** The file's absolute path. */
  readonly path: string;
  readonly bytes: number;
  readonly owner: StorageOwner;
  /** The file lies in a root the studio only reads: it is never a row. */
  readonly readOnly: boolean;
  /** The names of the installed models that need the file. */
  readonly usedBy: readonly string[];
  /** The delete of the file; absent when no catalog delete names it (it is counted in «Інші файли»). */
  readonly free?: StorageFree | undefined;
}

/**
 * The model files of every catalog (the deletion inventory of the four kinds). It scans the catalogs, so it runs only inside the count,
 * never on the request path.
 */
export type ModelFileList = () => Promise<readonly ModelFileRow[]>;
