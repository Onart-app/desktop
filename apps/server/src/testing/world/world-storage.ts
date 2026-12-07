import type { StorageDoors } from '../../storage.ts';

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

/** The made-up drive: 100 GB with 20 GB free, the figures the world's folder rows say. */
const DRIVE = { totalBytes: 100 * GIB, freeBytes: 20 * GIB } as const;

/** A folder's made-up size: 64 MB steps up to about 3 GB, the same for the same name, so a recount never moves a figure. */
const sizeOf = (folder: string): number => {
  const sum = Array.from(folder, (char) => char.charCodeAt(0)).reduce((a, b) => a + b, 0);
  return ((sum % 48) + 1) * 64 * MIB;
};

/**
 * The disk the world counts: a studio started with a pinned port never walks the PC's own disk, so without this its count never ends and the
 * disk page and the top bar's mark wait for ever. Every folder the studio lists holds a made-up size, the drive a made-up room, and a
 * build removal removes nothing.
 */
export const worldStorage = (): StorageDoors => ({
  walker: {
    walk: (folder) => Promise.resolve({ bytes: sizeOf(folder), files: 12, complete: true }),
  },
  drives: { read: () => Promise.resolve(DRIVE) },
  remover: () => Promise.resolve({ files: 0, bytes: 0 }),
});
