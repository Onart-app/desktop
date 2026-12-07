import type {
  FolderDisk,
  FolderMeter,
  MoveJournal,
  MoveJournalEntry,
} from '../application/ports.ts';

// The folders module's fakes: a meter over folders a test describes, and the move's journal and disk.

/** A journal kept in memory: the entry a move in flight left, and how often it was written. */
export interface MemoryMoveJournal extends MoveJournal {
  /** The entry now, without the promise. */
  entry: MoveJournalEntry | undefined;
  /** Every phase written, in order. */
  readonly phases: string[];
}

/** Builds a journal that holds `entry` at first (a move the last run left). */
export const makeMemoryMoveJournal = (entry?: MoveJournalEntry): MemoryMoveJournal => {
  const journal: MemoryMoveJournal = {
    entry,
    phases: [],
    read: () => Promise.resolve(journal.entry),
    write: (next) => {
      journal.entry = next;
      journal.phases.push(next.phase);
      return Promise.resolve();
    },
    clear: () => {
      journal.entry = undefined;
      return Promise.resolve();
    },
  };
  return journal;
};

/** A disk whose deletes go through `remove` (a memory disk's); folders are not modelled, so a folder never stays. */
export const makeMemoryFolderDisk = (
  remove: (path: string) => void,
): FolderDisk & { removed: string[] } => {
  const removed: string[] = [];
  return {
    removed,
    remove: (path) => {
      remove(path);
      removed.push(path);
      return Promise.resolve();
    },
    removeEmptyFolders: () => Promise.resolve(),
    removeFolder: () => Promise.resolve(),
  };
};

/** A meter the test controls: what each folder weighs, the room on its drive, and a weighing that waits. */
export interface FakeFolderMeter extends FolderMeter {
  /** What lies in `folder` from now on; `undefined` is a folder that cannot be read. */
  setBytes(folder: string, bytes: number | undefined): void;
  /** The free room on every drive from now on; `undefined` is a drive that does not answer. */
  setFree(bytes: number | undefined): void;
  /** How many weighings were made, per folder. */
  readonly weighed: (folder: string) => number;
  /** Holds the next weighing until the returned function is called. */
  hold(): () => void;
}

/** Builds a probe over `bytes` (folder → size) with `free` bytes on its drives. */
export const makeFakeFolderMeter = (
  bytes: Record<string, number | undefined> = {},
  free: number | undefined = 1_000,
): FakeFolderMeter => {
  const sizes = new Map(Object.entries(bytes));
  const counts = new Map<string, number>();
  let room: number | undefined = free;
  let held: Promise<void> | undefined;
  return {
    freeBytes: () => Promise.resolve(room),
    weigh: async (folder, signal) => {
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
      const waiting = held;
      held = undefined;
      await waiting;
      signal.throwIfAborted();
      return sizes.get(folder);
    },
    setBytes: (folder, size) => {
      sizes.set(folder, size);
    },
    setFree: (size) => {
      room = size;
    },
    weighed: (folder) => counts.get(folder) ?? 0,
    hold: () => {
      let release!: () => void;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
};
