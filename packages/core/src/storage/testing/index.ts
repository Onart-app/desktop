import type { DiskWalker, DriveProbe, DriveRoom, WalkResult } from '../application/ports.ts';

// The storage module's fakes: a walker over folders a test describes, and the room on its drives.

/** A walker the test controls: what each folder holds, and a walk that waits. */
export interface FakeDiskWalker extends DiskWalker {
  /** What lies in `folder` from now on; `undefined` is a folder that is not there. */
  set(folder: string, result: WalkResult | undefined): void;
  /** The folders walked, in order, with the time bound each was given and the folders it was told to leave out. */
  readonly walks: { folder: string; budgetMs: number; skip: readonly string[] }[];
  /** Holds the next walk until the returned function is called. */
  hold(): () => void;
}

/** Builds a walker over `folders` (folder → what it holds); a folder it does not name is not there. */
export const makeFakeDiskWalker = (
  folders: Readonly<Record<string, WalkResult | undefined>> = {},
): FakeDiskWalker => {
  const known = new Map(Object.entries(folders));
  const walks: { folder: string; budgetMs: number; skip: readonly string[] }[] = [];
  let held: Promise<void> | undefined;
  return {
    walk: async (folder, { signal, budgetMs, skip = [] }) => {
      walks.push({ folder, budgetMs, skip });
      const waiting = held;
      held = undefined;
      await waiting;
      signal.throwIfAborted();
      return known.get(folder);
    },
    set: (folder, result) => {
      known.set(folder, result);
    },
    walks,
    hold: () => {
      let release!: () => void;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
};

/** A drive probe over drives (`E:` → its room); a path on another drive is not answered. */
export const makeFakeDriveProbe = (drives: Readonly<Record<string, DriveRoom>>): DriveProbe => ({
  read: (path) => Promise.resolve(drives[path.slice(0, 2).toUpperCase()]),
});
