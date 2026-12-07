import { statfs } from 'node:fs/promises';

import type { DiskProbe } from '@onart/core';

/** What `fs.statfs` answers, reduced to what the probe reads. */
interface StatfsResult {
  readonly bsize: number | bigint;
  readonly bavail: number | bigint;
  readonly blocks: number | bigint;
}

/** Reads a volume's block counts (`fs.promises.statfs`); tests pass their own. */
export type Statfs = (path: string) => Promise<StatfsResult>;

/**
 * Reads the free space of the volume that holds a path (`statfs`: blocks available to us ×
 * block size). The cost is a syscall, so callers may ask on every status request.
 */
export const makeDiskProbe = (read: Statfs = (path) => statfs(path)): DiskProbe => ({
  usage: async (path) => {
    const stats = await read(path);
    const block = Number(stats.bsize);
    return { freeBytes: Number(stats.bavail) * block, totalBytes: Number(stats.blocks) * block };
  },
});
