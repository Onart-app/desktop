import { HOME_UV_CACHE, withEnv } from './helpers.ts';

import type { InstallOptions } from './types.ts';

/**
 * Prunes uv's cache after a good install or update (`uv cache prune`: what no environment uses any more), only a cache the studio
 * made for itself (`<home>\.uv-cache`, see `chooseUvCache`) in one of `homes`: the cache a person keeps on a drive of his own
 * (`UV_CACHE_DIR`) is never touched. A prune that fails is no failure of the install: the next good run prunes again.
 * @returns whether the prune ran and ended well
 */
export const pruneOwnUvCache = async (
  options: Pick<InstallOptions, 'run' | 'uvExe' | 'uvCacheDir' | 'env' | 'home'>,
  homes: readonly string[] = [options.home],
): Promise<boolean> => {
  const cache = options.uvCacheDir.toLowerCase();
  if (!homes.some((home) => cache === `${home}\\${HOME_UV_CACHE}`.toLowerCase())) {
    return false;
  }
  try {
    const env = withEnv(options.env ?? process.env, {
      UV_CACHE_DIR: options.uvCacheDir,
      UV_NO_CONFIG: '1',
    });
    const result = await options.run({
      command: options.uvExe ?? 'uv',
      args: ['cache', 'prune'],
      cwd: options.home,
      env,
    });
    return result.code === 0;
  } catch {
    return false; // uv could not start or was stopped: nothing is lost, the next good run prunes it
  }
};
