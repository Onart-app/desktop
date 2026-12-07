import { makeDiskProbe } from './disk-probe.ts';
import { makeDiskWalker } from './disk-walker.ts';
import { makeDriveProbe } from './drive-probe.ts';
import { newTally, nodeWalkFs, walkFolder } from './folder-walk.ts';
import { makeFreeSpace } from './free-bytes.ts';

import type { DiskProbe, DiskWalker, DriveProbe, FolderMeter } from '@onart/core';

/**
 * core's `FolderMeter` over node:fs: the free room of a folder's drive, and the weight of the files under it. Read-only; the
 * walk checks `signal` at each folder and slice of files and follows no link, so a folder that links elsewhere (a model folder
 * shared with another tool) is counted only for the files it holds itself.
 *
 * It is also the disk usage's `DiskWalker` (the files under a folder to a time bound, folders another place counts left out) and
 * `DriveProbe` (the total and free bytes of a drive): one meter reads the disk for both.
 */
export const makeFolderMeter = (
  disk: DiskProbe = makeDiskProbe(),
): FolderMeter & DiskWalker & DriveProbe => ({
  ...makeFreeSpace(disk),
  ...makeDiskWalker(),
  ...makeDriveProbe(disk),
  weigh: async (folder, signal) => {
    const tally = newTally();
    try {
      await walkFolder(folder, tally, { fs: nodeWalkFs, signal });
      return tally.bytes;
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      return undefined; // missing or refused: the folder has no figure
    }
  },
});
