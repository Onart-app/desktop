import type { FolderMoveKind, FolderRoomRefusal } from '@onart/contracts';

/** Reads the free room of a drive (infra: the drive's free-space probe, asked of the folder or its nearest parent that exists). */
export interface FreeSpace {
  /** Free bytes on the drive that holds `folder`, or would hold it; `undefined` when the drive does not answer. */
  freeBytes(folder: string): Promise<number | undefined>;
}

/** Reads the folders the studio keeps (infra: node:fs and the drive's free-space probe). */
export interface FolderMeter extends FreeSpace {
  /**
   * Bytes of the files under `folder`, every folder below it walked, links not followed; `undefined` when it cannot be read
   * (it does not exist, or access is refused). Stops, rejecting, when `signal` aborts.
   */
  weigh(folder: string, signal: AbortSignal): Promise<number | undefined>;
}

/**
 * What a folder's own place says against the engines and the models, beside the studio's folder rules (infra: a write probe and the
 * engine's deepest path): why nothing of them can go in `folder`, or undefined when they can.
 */
export type FolderFit = (folder: string) => Promise<FolderRoomRefusal | undefined>;

/** What the move's journal says: which folder moves where, and whether the folder in force switched yet. */
export interface MoveJournalEntry {
  readonly kind: FolderMoveKind;
  readonly from: string;
  readonly to: string;
  /** `filling` until the folder in force switched (the old one stays in force), `switched` after (the clear resumes). */
  readonly phase: 'filling' | 'switched';
}

/** The one record of a move in flight, kept on disk (infra: `data\run\folder-move.json`): it makes a restart safe. */
export interface MoveJournal {
  /** The entry left by a move that did not end, or undefined. */
  read(): Promise<MoveJournalEntry | undefined>;
  /** Replaces the entry (written before the first copy, and when the folder in force switched). */
  write(entry: MoveJournalEntry): Promise<void>;
  /** Ends the record: nothing is in flight. */
  clear(): Promise<void>;
}

/** What the clear may delete (infra: node:fs): a file the move copied, and the folders it leaves empty. */
export interface FolderDisk {
  /** Deletes one file; a file that is already gone is no error. */
  remove(path: string): Promise<void>;
  /** Removes every folder under `root`, and `root` itself, that holds nothing; a folder that holds a file stays. */
  removeEmptyFolders(root: string): Promise<void>;
  /** Removes `folder` only when it holds nothing at all (no file, folder or link); one that holds anything, or is gone, stays. */
  removeFolder(folder: string): Promise<void>;
}

/** The engine's own steps of a move: it is rebuilt at the target, never copied, and cleared by its list. */
export interface EngineMove {
  /**
   * Whether `from` holds an engine of ours (its install record stands and the files it names are there). A home that holds none is not
   * rebuilt at the target: there is nothing to carry, and a move that has nothing else to carry is refused as `nothing-to-move`.
   */
  holds(from: string): Promise<boolean>;
  /** The bytes the rebuild at the target needs (its estimate), or null when it cannot be told. */
  estimate(from: string): Promise<number | null>;
  /** Builds the engine at `to` (the venv from the package cache, the files the install tracks); aborts with `signal`. */
  rebuild(to: string, signal: AbortSignal): Promise<void>;
  /** Deletes the old folder's own files by the list its install record keeps; answers how many entries of it stayed. */
  clear(from: string): Promise<number>;
  /**
   * The folder that moves with the engine's, when one stands beside it and its place follows the engine's (llama.cpp in the engines'
   * root): its two ends for a move of the engine from `from` to `to`, or undefined when it does not change place. It is copied and
   * checked like any folder of files, switched with the engine and cleared by its own files.
   */
  alongside?(ends: Ends): Ends | undefined;
}

/** The two ends of a folder that moves. */
export interface Ends {
  readonly from: string;
  readonly to: string;
}
