import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { DEFAULT_TORCH_BUILD, sameFolder } from '@onart/contracts';

import { RESOURCE_DIR, RESOURCE_FILES, TORCH_BUILDS } from './pins.ts';
import { lockSha256 } from './record.ts';

import type { TorchBuild } from '@onart/contracts';

const SKIPPED_DIRS = new Set(['__pycache__', 'tests', '.pytest_cache']);

const listFiles = async (root: string, relative: string): Promise<string[]> => {
  const entries = await readdir(join(root, relative), { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(relative, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) found.push(...(await listFiles(root, path)));
    } else if (entry.isFile()) {
      found.push(path);
    }
  }
  return found;
};

/** The files of the resources that belong in the engine home (relative paths): what an install copies in, and what a clear of a moved home deletes. */
export const resourceFiles = async (resources: string): Promise<string[]> => {
  const named: string[] = [];
  for (const file of RESOURCE_FILES) {
    if ((await readFile(join(resources, file)).catch(() => undefined)) !== undefined) {
      named.push(file);
    }
  }
  return [...named, ...(await listFiles(resources, RESOURCE_DIR))];
};

const sameBytes = async (a: string, b: string): Promise<boolean> => {
  const [left, right] = await Promise.all([readFile(a), readFile(b).catch(() => undefined)]);
  return right !== undefined && left.equals(right);
};

const copyAtomic = async (source: string, target: string): Promise<void> => {
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await copyFile(source, temp);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
};

/**
 * Lists, or with `write` copies, the resource files that differ from the home's copy. A copy
 * goes through a temp name and a rename. Files only in the home are left alone.
 * @returns the relative paths that differ (and were copied when `write` is true)
 */
export const syncResources = async (
  resources: string,
  home: string,
  write: boolean,
): Promise<string[]> => {
  const changed: string[] = [];
  for (const file of await resourceFiles(resources)) {
    const target = join(home, file);
    if (await sameBytes(join(resources, file), target)) continue;
    changed.push(file);
    if (write) await copyAtomic(join(resources, file), target);
  }
  return changed;
};

/**
 * Brings the home's copy of the shipped engine files up to date before an engine start: an update of the app that kept the
 * lock leaves the home's old `launch.py` and pack, and an old launcher cannot answer a newer studio (the engine secret). For an installed app only: in the repo the home is the main tree's. It does nothing when the resources are the
 * home, when the app ships no lock for `build` (the installed engine's, `cu130` for a record that names none), or when that
 * lock differs from `installedLock`: that is a sync the user asks for (new packages go with the new files).
 * @returns the relative paths copied
 */
export const syncResourcesAtStart = async (
  resources: string,
  home: string,
  installedLock: string,
  build: TorchBuild = DEFAULT_TORCH_BUILD,
): Promise<string[]> => {
  if (sameFolder(resolve(resources), resolve(home))) return [];
  const lock = join(resources, TORCH_BUILDS[build].lock);
  if (!existsSync(lock) || (await lockSha256(lock)) !== installedLock) return [];
  return syncResources(resources, home, true);
};
