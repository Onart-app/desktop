import { groupByDrive, toDiskStatus } from '../domain/disk.ts';

import type { DiskRoot } from '../domain/disk.ts';
import type { DiskProbe } from './ports.ts';
import type { DiskStatus } from '@onart/contracts';

/** What `makeReadDisks` needs. */
export interface ReadDisksDeps {
  probe: DiskProbe;
  /** The places the studio writes to now: the data dir and every project's output root. */
  roots: () => readonly DiskRoot[];
  /** Hears a drive that could not be read (it is left out of the answer). */
  onError: (drive: string, error: unknown) => void;
}

/** Reads the free space of every drive the studio writes to. */
export type ReadDisks = () => Promise<DiskStatus[]>;

/**
 * Builds the disk reader behind `system.status`: one entry per drive of
 * `roots()`, `low` under 5 GB. A drive that cannot be read is reported to `onError` and left
 * out, so a vanished output root never breaks the status.
 */
export const makeReadDisks =
  ({ probe, roots, onError }: ReadDisksDeps): ReadDisks =>
  async () => {
    const drives = await Promise.all(
      groupByDrive(roots()).map(async (group): Promise<DiskStatus | undefined> => {
        try {
          return toDiskStatus(group, await probe.usage(group.probePath));
        } catch (error) {
          onError(group.drive, error);
          return undefined;
        }
      }),
    );
    return drives.filter((disk) => disk !== undefined);
  };
