import type { DiskStatus } from '@onart/contracts';

/** The warning line: a drive with less free space than this is `low`. */
export const LOW_DISK_BYTES = 5 * 1024 ** 3;

const MB = 1024 ** 2;

/** One place the studio writes to: its data dir or a project's output root (Windows path). */
export interface DiskRoot {
  /** What lives there: `data` or a project slug. */
  readonly label: string;
  /** Windows absolute path; one that does not start with a drive letter is ignored. */
  readonly path: string;
}

/** The roots of one drive, with a path on it to ask about. */
export interface DriveGroup {
  readonly drive: string;
  readonly holds: readonly string[];
  /** The first root's path: any path on the drive reports the same free space. */
  readonly probePath: string;
}

/** Groups roots by drive letter (upper case), in first-seen order; labels are listed once. */
export const groupByDrive = (roots: readonly DiskRoot[]): DriveGroup[] => {
  const groups = new Map<string, { holds: string[]; probePath: string }>();
  for (const root of roots) {
    const letter = /^([A-Za-z]):/.exec(root.path)?.[1];
    if (letter === undefined) {
      continue;
    }
    const drive = `${letter.toUpperCase()}:`;
    const group = groups.get(drive) ?? { holds: [], probePath: root.path };
    if (!group.holds.includes(root.label)) {
      group.holds.push(root.label);
    }
    groups.set(drive, group);
  }
  return [...groups].map(([drive, group]) => ({ drive, ...group }));
};

/** The status of a drive from its raw byte counts; `low` when free space is under 5 GB. */
export const toDiskStatus = (
  group: DriveGroup,
  usage: { freeBytes: number; totalBytes: number },
): DiskStatus => ({
  drive: group.drive,
  holds: [...group.holds],
  freeMb: Math.floor(usage.freeBytes / MB),
  totalMb: Math.floor(usage.totalBytes / MB),
  low: usage.freeBytes < LOW_DISK_BYTES,
});
