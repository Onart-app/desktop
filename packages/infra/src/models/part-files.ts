import { lstat, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { retryingBusy } from '../files/rename-retrying.ts';
import { under } from './holding-folder.ts';

import type { FoundPart, PartFiles, SplitSetFiles } from '@onart/core';

/** What the downloader adds to a file's name while it writes it. */
const SUFFIX = '.part';

/** How deep below the scanned folder a `.part` is looked for: `<owner>/<repo>/<dirs of the path>/<file>`. */
const MAX_DEPTH = 8;

/** The most `.part` files a scan answers: a studio does not leave hundreds, and the list stays a list. */
const MAX_FOUND = 200;

/** The `.part` of `<root>/<folder>/<name>`, below `root` (a segment that climbs out is refused). */
const partPath = (root: string, folder: string, name: string): string =>
  under(root, `${folder}/${name}${SUFFIX}`);

/** The size of a regular file at `path`; `undefined` for a missing path, a link, a folder or anything else. */
const regularSize = async (path: string): Promise<number | undefined> => {
  try {
    const info = await lstat(path);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined; // nothing there (or nothing readable): not a leftover of ours either way
  }
};

/** The `.part` files of `dir` and of the folders below it (links are not followed), as paths below `base`. */
const walk = async (
  base: string,
  dir: string,
  depth: number,
  found: FoundPart[],
): Promise<void> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (found.length >= MAX_FOUND) {
      return;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory() && depth < MAX_DEPTH) {
      await walk(base, path, depth + 1, found);
    } else if (entry.isFile() && entry.name.endsWith(SUFFIX) && entry.name.length > SUFFIX.length) {
      const sizeBytes = await regularSize(path);
      if (sizeBytes !== undefined) {
        found.push({
          path: path
            .slice(base.length + 1)
            .replaceAll('\\', '/')
            .slice(0, -SUFFIX.length),
          sizeBytes,
        });
      }
    }
  }
};

/** Deletes the regular file at `path` (a busy delete is tried again briefly); whether it was there. A link, a folder or anything else is left alone. */
const removeRegular = async (path: string): Promise<boolean> => {
  if ((await regularSize(path)) === undefined) {
    return false;
  }
  try {
    await retryingBusy(() => unlink(path));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return false; // gone between the look and the delete
    }
    throw new AppError('INTERNAL', `Could not delete ${path}: ${(error as Error).message}`, {
      details: { reason: 'io', code },
      cause: error,
    });
  }
  return true;
};

/**
 * core's `PartFiles` over node:fs: the studio's own `.part` files in a model root. It reads and deletes a regular file named
 * `<name>.part` only; a link, a folder or any other file is left alone, and a path that climbs out of the root is refused. A busy
 * delete (Defender holds a new file) is tried again briefly.
 */
export const makePartFiles = (): PartFiles => ({
  size: async (root, folder, name) => regularSize(partPath(root, folder, name)),
  scan: async (root, folder) => {
    const base = under(root, folder);
    const found: FoundPart[] = [];
    await walk(base, base, 0, found);
    return found;
  },
  remove: async (root, folder, name) => removeRegular(partPath(root, folder, name)),
});

/**
 * The deleting half of core's `SplitSetFiles` over node:fs: one finished file `<root>/<folder>/<name>` of a split download. It deletes a regular file
 * only; a link, a folder or any other file is left alone, and a path that climbs out of the root is refused.
 */
export const makeFinishedFiles = (): Pick<SplitSetFiles, 'remove'> => ({
  remove: async (root, folder, name) => removeRegular(under(root, `${folder}/${name}`)),
});
