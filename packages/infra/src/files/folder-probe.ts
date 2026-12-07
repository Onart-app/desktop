import { stat } from 'node:fs/promises';

/** The error codes that say a path is not a folder there: nothing at the path, a drive that is gone, or a file in the way. */
const GONE = new Set(['ENOENT', 'ENOTDIR']);

/**
 * `FolderProbe`: whether `path` is a directory, by one `stat` (no listing, so it reads no folder's content). Resolves
 * `false` only for a path that is definitely not there (`ENOENT`, `ENOTDIR`, the code a missing drive letter gives too) and rejects
 * with the system's error for anything else (a permission, a share that does not answer), which the caller reads as «unknown».
 */
export const probeFolder = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (error instanceof Error && 'code' in error && GONE.has(String(error.code))) {
      return false;
    }
    throw error;
  }
};
