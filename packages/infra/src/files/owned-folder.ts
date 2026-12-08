import { mkdir, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { systemClock } from '../clock/system-clock.ts';

/**
 * The file Onart writes into a place root it made (the gallery, a project folder, the models folder, the engines' root, the target of a
 * move): the uninstaller takes a folder with it whole and, without it, only the files its records name.
 */
export const OWNED_FOLDER_FILE = '.onart-made.json';

/**
 * Makes `path` (and the folders above it) when it is missing and writes the marker into it; a folder that is there already is left as
 * it is, with no marker: only a folder Onart made is Onart's whole. A marker that cannot be written leaves the folder unmarked, which is
 * the safe side (its removal then takes only what the records name), so it never fails the act that needed the folder.
 * @returns whether the folder was made now
 */
export const ownedFolder = async (path: string): Promise<boolean> => {
  // `mkdir` answers the first folder it made, and nothing when the folder was there: no look before the make to race
  const made = await mkdir(path, { recursive: true });
  if (made === undefined) {
    return false;
  }
  await writeFile(
    join(path, OWNED_FOLDER_FILE),
    `${JSON.stringify({ made: systemClock.now().toISOString() })}\n`,
    { flag: 'wx' },
  ).catch(() => undefined);
  return true;
};

/**
 * Removes `folder` when it is empty or holds only its marker (a folder Onart made and nothing was put in); a folder that holds anything
 * else stays, as `rmdir` leaves it (`ENOTEMPTY`).
 * @throws the error `rmdir` throws
 */
export const rmdirOwned = async (folder: string): Promise<void> => {
  const names = await readdir(folder);
  if (names.length === 1 && names[0] === OWNED_FOLDER_FILE) {
    await unlink(join(folder, OWNED_FOLDER_FILE)).catch(() => undefined); // rmdir below tells whether it went
  }
  await rmdir(folder);
};
