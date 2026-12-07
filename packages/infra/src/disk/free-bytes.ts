import { dirname } from 'node:path';

import type { DiskProbe, FreeSpace } from '@onart/core';

/** What a drive's probe says: its total and free bytes. */
type Room = Awaited<ReturnType<DiskProbe['usage']>>;

/**
 * The room of the volume that holds `path`, asking the nearest folder at or above it that answers (a folder not made yet sits on the
 * drive of its parent); `undefined` when no folder up to the root does.
 */
export const roomAt = async (disk: DiskProbe, path: string): Promise<Room | undefined> => {
  for (let at = path; ; at = dirname(at)) {
    try {
      return await disk.usage(at);
    } catch {
      // this folder is not there (yet): the drive is the same one up the path
      if (dirname(at) === at) {
        return undefined;
      }
    }
  }
};

/** Free bytes of the volume that holds `path` ({@link roomAt}); `undefined` when no folder up to the root answers. */
export const freeBytesAt = async (disk: DiskProbe, path: string): Promise<number | undefined> =>
  (await roomAt(disk, path))?.freeBytes;

/** core's `FreeSpace` over a disk probe: the one reading of a folder's free room that the adapters spread into their port. */
export const makeFreeSpace = (disk: DiskProbe): FreeSpace => ({
  freeBytes: (folder) => freeBytesAt(disk, folder),
});
