import { mkdtemp, rmdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { FolderFit } from '@onart/core';

/** What `makeFolderFit` reads. */
export interface FolderFitDeps {
  /**
   * The most characters the folder for engines and models may have so the deepest path the engine writes below it stays within the
   * system's limit; undefined where the system has none or the engine's files cannot be read (the length is then not judged).
   */
  readonly longest: () => Promise<number | undefined>;
}

/** The folder, or its nearest parent that is there: the place a new folder would be made in. */
const nearestFolder = async (folder: string): Promise<string | undefined> => {
  let at = folder;
  for (;;) {
    try {
      return (await stat(at)).isDirectory() ? at : undefined;
    } catch {
      const parent = dirname(at);
      if (parent === at) {
        return undefined;
      }
      at = parent;
    }
  }
};

/** Whether something can be made in `folder`: a scratch folder is made in it and removed again. */
const takesFiles = async (folder: string): Promise<boolean> => {
  try {
    await rmdir(await mkdtemp(join(folder, '.onart-probe-')));
    return true;
  } catch {
    // any refusal of the system (rights, a read-only drive, a share that went away) is the answer: nothing can be written there
    return false;
  }
};

/**
 * `FolderFit` over the file system: a folder longer than the engine's deepest path allows is `too-long`; a folder, or the nearest
 * parent of one that is not there yet, that takes no new file (or is a file) is `not-writable`. Writes nothing that stays.
 */
export const makeFolderFit =
  ({ longest }: FolderFitDeps): FolderFit =>
  async (folder) => {
    const max = await longest();
    if (max !== undefined && folder.replace(/[\\/]+$/, '').length > max) {
      return { kind: 'too-long', max };
    }
    const place = await nearestFolder(folder);
    return place !== undefined && (await takesFiles(place)) ? undefined : { kind: 'not-writable' };
  };
