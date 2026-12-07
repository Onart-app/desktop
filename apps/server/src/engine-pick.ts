import { readdir, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import { holdsEngineRecord } from '@onart/infra';

import { isComfyHomeName } from './engine-home.ts';
import { driveRefusal, isDriveRoot } from './paths-policy.ts';

/** Whether two spellings name one folder (Windows paths are not case-sensitive). */
const sameFolder = (a: string, b: string): boolean =>
  resolve(a).toLowerCase() === resolve(b).toLowerCase();

/** The home's name in a root where nothing is installed yet. */
const NO_HOME = 'comfy';

/** The time of a home's install record: the newer record is the newer build. */
const recordTimeOf = async (home: string): Promise<number> =>
  (await stat(join(home, 'install.json')).catch(() => undefined))?.mtimeMs ?? 0;

/** The `comfy*` folders of `root` that hold an install record (judged by the folder itself: a root moved by hand keeps its engines), newest record first. */
const installedHomesIn = async (root: string): Promise<string[]> => {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []); // a root not made yet holds nothing
  const homes = entries
    .filter((entry) => entry.isDirectory() && isComfyHomeName(entry.name))
    .map((entry) => join(root, entry.name));
  const found = await Promise.all(
    homes.map(async (home) =>
      (await holdsEngineRecord(home)) ? { home, time: await recordTimeOf(home) } : undefined,
    ),
  );
  return found
    .filter((one) => one !== undefined)
    .sort((a, b) => b.time - a.time)
    .map((one) => one.home);
};

/**
 * ComfyUI's home for a folder the user picked on the «Рушій» row (`paths.engine`): a folder named like a home (`comfy`, `comfy-v…`)
 * or holding an install record is the home itself; any other folder is an engines root, and its home is the one `current` names when
 * it lies inside, else the newest `comfy*` folder with a record, else `<root>\comfy` (nothing installed there yet). A bare drive or a
 * path that is no local folder is returned as it came, for the paths judge to refuse: nothing is read there. A home the config has
 * named (`held`: the one in force and those before it) is taken back as it is, so «Скасувати» of a change restores it exactly.
 */
const engineHomeFor = async (
  folder: string,
  current: string,
  held: readonly string[],
): Promise<string> => {
  if (isDriveRoot(folder) || driveRefusal(folder, 'the engine folder') !== undefined) {
    return folder;
  }
  if (
    isComfyHomeName(basename(folder)) ||
    held.some((home) => sameFolder(home, folder)) ||
    (await holdsEngineRecord(folder))
  ) {
    return folder;
  }
  const homes = await installedHomesIn(folder);
  const kept = homes.find((home) => sameFolder(home, current));
  return kept ?? homes[0] ?? join(folder, NO_HOME);
};

/**
 * `patch` with the `paths.engine` it names resolved to ComfyUI's home ({@link engineHomeFor}); a patch that names none (or forgets it
 * with an empty text) comes back as it is. `held` are the homes the config has named before (see {@link engineHomeFor}).
 */
export const withPickedEngineHome = async <
  T extends { paths?: { engine?: string | undefined } | undefined },
>(
  patch: T,
  current: string,
  held: readonly string[] = [],
): Promise<T> => {
  const picked = patch.paths?.engine;
  return picked === undefined || picked === ''
    ? patch
    : {
        ...patch,
        paths: { ...patch.paths, engine: await engineHomeFor(picked, current, [current, ...held]) },
      };
};
