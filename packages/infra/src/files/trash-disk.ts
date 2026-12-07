import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { sha256OfFile } from './sha256-of-file.ts';
import { walkFiles } from './walk-files.ts';

import type { TrashDisk } from '@onart/core';

/** The volume of the nearest existing folder holding `path` (`stat` follows a junction or a mounted folder). */
const volumeOf = async (path: string): Promise<number> => {
  let folder = dirname(path);
  for (;;) {
    try {
      return (await stat(folder)).dev;
    } catch (error) {
      const up = dirname(folder);
      if (up === folder) {
        throw error;
      }
      folder = up;
    }
  }
};

/**
 * core's `TrashDisk` over node:fs: a file's sha256, streamed (`undefined` when it cannot be read: gone or
 * locked, so no copy is ever taken for verified), whether two paths' folders share a volume by `stat().dev` (a folder that
 * cannot be read counts as another volume: the verified copy), and the files and folders below a folder, links not
 * followed. Read-only.
 */
export const makeTrashDisk = (): TrashDisk => ({
  sha256: (path) => sha256OfFile(path).catch(() => undefined),
  sameVolume: async (a, b) => {
    // an unreadable drive takes the verified copy, never the bare rename
    const [one, two] = await Promise.all([volumeOf(a), volumeOf(b)]).catch(() => [0, 1]);
    return one === two;
  },
  list: async (folder) => {
    const folders: string[] = [];
    const files = await walkFiles(
      folder,
      () => true,
      (path) => folders.push(path),
    );
    return { files, folders };
  },
});
