import { AppError } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { CopyOptions, GalleryEntry, GalleryFiles } from './ports.ts';

/** Space kept free on the target's drive beyond the files themselves. */
export const SPACE_MARGIN_BYTES = 256 * 1024 * 1024;

/** One file a folder move copies: where from, where to, and what it was when it was scanned. */
export interface CopyItem {
  readonly source: string;
  readonly target: string;
  readonly entry: GalleryEntry;
  /** Whether the target does not exist yet (a retry finds the rest already there). */
  readonly absent: boolean;
}

const GIB = 1024 ** 3;
/** Gibibytes with one decimal, for a refusal's line. */
const gib = (bytes: number): string => (bytes / GIB).toFixed(1);

/**
 * The scanned `entry` as a file to copy from `source` to `target` (through `rewrite`), marked absent or already there.
 * @throws {AppError} `INVALID_INPUT` (`occupied`) when the target already holds a different file
 */
export const copyItemOf = async (
  files: GalleryFiles,
  entry: GalleryEntry,
  { source, target }: Pick<CopyItem, 'source' | 'target'>,
  rewrite?: CopyOptions['rewrite'],
): Promise<CopyItem> => {
  const match = await files.check(source, target, rewrite, { sizeOnly: true });
  if (match === 'differs') {
    throw new AppError('INVALID_INPUT', `${target} already holds a different file`, {
      details: { key: 'to', reason: 'occupied', path: target },
    });
  }
  return { source, target, entry, absent: match === 'absent' };
};

/**
 * Refuses a target whose drive lacks room for `need` bytes and the margin; `what` names the folder in the refusal's line.
 * @throws {AppError} `CONFLICT` (`low-disk`)
 */
export const ensureRoom = async (
  files: GalleryFiles,
  { to, need, what }: { readonly to: string; readonly need: number; readonly what: string },
): Promise<void> => {
  const free = await files.freeBytes(to);
  if (free === undefined) {
    throw new Error(`no folder at or above ${to} answers for its free room`);
  }
  if (free < need + SPACE_MARGIN_BYTES) {
    throw conflictRefusal(
      'low-disk',
      `Not enough free space for ${what}: ${gib(need)} GiB needed, ${gib(free)} GiB free`,
      { needBytes: need, freeBytes: free },
    );
  }
};

/** Sets of files compared by path, size and time: why two scans of a root differ, or undefined. */
export const changedBetween = (
  before: readonly GalleryEntry[],
  after: readonly GalleryEntry[],
): string | undefined => {
  const now = new Map(after.map((entry) => [entry.path, entry]));
  const gone = before.find((entry) => {
    const same = now.get(entry.path);
    return same?.size !== entry.size || same.mtimeMs !== entry.mtimeMs;
  });
  if (gone !== undefined) {
    return gone.path;
  }
  const known = new Set(before.map((entry) => entry.path));
  return after.find((entry) => !known.has(entry.path))?.path;
};
