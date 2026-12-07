import { roomAt } from './free-bytes.ts';

import type { DiskProbe, DriveProbe } from '@onart/core';

/** core's `DriveProbe` over a disk probe: the total and free bytes of the drive that holds a folder, or would hold it. */
export const makeDriveProbe = (disk: DiskProbe): DriveProbe => ({
  read: async (path) => {
    const room = await roomAt(disk, path);
    return room === undefined
      ? undefined
      : { totalBytes: room.totalBytes, freeBytes: room.freeBytes };
  },
});
