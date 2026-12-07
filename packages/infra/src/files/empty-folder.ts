import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** What {@link emptyFolder} may be told. */
export interface EmptyFolderOptions {
  /** Only entries last written before this moment (ms since the epoch) go; absent, every entry goes. */
  readonly before?: number | undefined;
}

/**
 * Removes what lies inside `dir`, one entry at a time: a file, a link (never followed) or a folder with all it holds. The folder
 * itself stays. For a folder only the studio writes into (a scratch or a temp folder), so what a crash left there does not pile up.
 * A missing folder is empty already; an entry that cannot go (a scanner or a running process holds it) stays for the next call.
 * @returns how many entries went
 */
export const emptyFolder = async (
  dir: string,
  options: EmptyFolderOptions = {},
): Promise<number> => {
  const names = await readdir(dir).catch((): string[] => []);
  let removed = 0;
  for (const name of names) {
    const path = join(dir, name);
    const info = await lstat(path).catch(() => undefined);
    if (info === undefined || (options.before !== undefined && info.mtimeMs >= options.before)) {
      continue;
    }
    await rm(path, { recursive: true, force: true }).then(
      () => (removed += 1),
      () => undefined, // held for the moment: the next call takes it
    );
  }
  return removed;
};
