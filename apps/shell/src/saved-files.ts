/**
 * The real {@link SavedFilesPort} over `node:fs`: the one thing the shell does to a file a save left wherever the user chose
 * (outside the data folder) is removing the empty file a broken download left. Tested on temp dirs.
 */
import { lstat, unlink } from 'node:fs/promises';

import type { SavedFilesPort } from './ports.ts';

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/** The saved-file calls on this PC's disks. */
export const nodeSavedFiles = (): SavedFilesPort => ({
  removeIfEmpty: async (file) => {
    try {
      const found = await lstat(file);
      if (!found.isFile() || found.size !== 0) return false;
      await unlink(file);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },
});
