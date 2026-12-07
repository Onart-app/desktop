import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Paths under an engine home; launch.py and the supervisor assume the same layout. */
export interface EngineLayout {
  readonly home: string;
  readonly comfyDir: string;
  readonly venvDir: string;
  readonly venvPython: string;
  readonly pythonDir: string;
  readonly hfDir: string;
  readonly cacheDir: string;
  readonly tmpDir: string;
  readonly modelPaths: string;
  readonly installRecord: string;
  readonly installLock: string;
}

/** The layout of one engine home. Pure. */
export const engineLayout = (home: string): EngineLayout => ({
  home,
  comfyDir: join(home, 'ComfyUI'),
  venvDir: join(home, '.venv'),
  venvPython: join(home, '.venv', 'Scripts', 'python.exe'),
  pythonDir: join(home, 'python'),
  hfDir: join(home, 'hf'),
  cacheDir: join(home, 'cache'),
  tmpDir: join(home, 'cache', 'tmp'),
  modelPaths: join(home, 'extra_model_paths.yaml'),
  installRecord: join(home, 'install.json'),
  installLock: join(home, 'install.lock'),
});

/**
 * The folder an engine update builds in, beside the home in use: `comfy-<tag>-<lock8>` (the pinned ComfyUI tag and the first
 * eight characters of the lock's sha256). One function names it, and the name is never a folder that exists (`exists`, the disk by
 * default): when the plain name is the home in use or an earlier build, the next free number is added, so an update never builds
 * over the engine that runs or over another build.
 */
export const asideHomeOf = (
  inUse: string,
  tag: string,
  lock: string,
  exists: (path: string) => boolean = existsSync,
): string => {
  const base = `comfy-${tag}-${lock.slice(0, 8)}`;
  const here = resolve(inUse).toLowerCase();
  for (let number = 1; ; number += 1) {
    const candidate = resolve(
      dirname(resolve(inUse)),
      number === 1 ? base : `${base}-${String(number)}`,
    );
    if (candidate.toLowerCase() !== here && !exists(candidate)) return candidate;
  }
};
