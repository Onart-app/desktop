import { rmSync } from 'node:fs';

import { AppError } from '@onart/contracts';

import { renameRetryingSync } from '../files/rename-retrying.ts';

import type { DatabaseSync } from 'node:sqlite';

/** SQLite's `SQLITE_FULL`: the disk, or the database's size limit, left no room. */
const SQLITE_FULL = 13;

/** Whether `error` says the copy had no room (SQLite's own full code, or the OS's `ENOSPC`). */
const noRoom = (error: unknown): boolean =>
  error instanceof Error &&
  ((error as { errcode?: unknown }).errcode === SQLITE_FULL ||
    (error as { code?: unknown }).code === 'ENOSPC' ||
    /disk is full|no space left/i.test(error.message));

/** Removes a file of ours; one a scanner holds for the moment stays for the next copy, and nothing is lost. */
export const removeIfFree = (path: string): void => {
  try {
    rmSync(path, { force: true });
  } catch {
    // held for the moment: the next copy removes it
  }
};

/**
 * Copies the database to `copy` with `VACUUM INTO` (a plain, readable SQLite file at the schema it has now), written as a `.part` and
 * named only when whole, so what a crash leaves never reads as a copy. A failure removes the part and is thrown as it came.
 */
export const vacuumCopy = (db: DatabaseSync, copy: string): void => {
  const part = `${copy}.part`;
  try {
    db.prepare('VACUUM INTO ?').run(part);
    renameRetryingSync(part, copy);
  } catch (error) {
    removeIfFree(part);
    throw error;
  }
};

/** The `details.reason` a failed copy carries: when the disk is full, and any other cause. */
export interface CopyReasons {
  readonly full: string;
  readonly other: string;
}

/**
 * The `INTERNAL` error of a copy of `file` that failed, saying `when` it was made («before updating it»); the reason is `reasons.full`
 * when the disk is full (the message says so), else `reasons.other`.
 */
export const copyFailure = (
  error: unknown,
  { file, copy, when }: { readonly file: string; readonly copy: string; readonly when: string },
  reasons: CopyReasons,
): AppError => {
  const full = noRoom(error);
  return new AppError(
    'INTERNAL',
    full
      ? `There is not enough room on the disk to copy ${file} ${when}; free some space and start again`
      : `Cannot copy ${file} ${when}: ${error instanceof Error ? error.message : String(error)}`,
    { details: { reason: full ? reasons.full : reasons.other, file, copy }, cause: error },
  );
};
