/**
 * The disk half of the licence list generator: reads the dependency trees and the engine's locks, and reads and writes
 * `third-party.json`. The decisions are in `list.ts`, `npm.ts` and `python.ts`.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { ThirdPartyListSchema } from '../../packages/contracts/src/third-party.ts';

import { BUNDLED_TOOLS, assembleList, listText, pythonEntries } from './list.ts';
import { readNpmPackages } from './npm.ts';
import { fetchGithubLicense, fetchPypi, readLock } from './python.ts';

import type { GithubLookup, PypiLookup } from './list.ts';
import type { LockedPackages } from './python.ts';
import type { ThirdPartyList } from '../../packages/contracts/src/third-party.ts';

/** Where the list is written: the SPA's static files, so the build copies it beside the pages and the dev server serves it. */
export const LIST_FILE = (repoDir: string): string =>
  join(repoDir, 'apps', 'web', 'public', 'third-party.json');

/** The engine's lock files (the base lock and one per GPU vendor), merged: every package any of them pins. */
export const readLocks = (repoDir: string): LockedPackages => {
  const dir = join(repoDir, 'engines', 'comfy');
  const locked: LockedPackages = new Map();
  for (const file of readdirSync(dir).filter((name) => /^requirements.*\.lock$/.test(name))) {
    readLock(readFileSync(join(dir, file), 'utf8'), locked);
  }
  return locked;
};

/** The list on disk, or undefined when there is none or it is not a list of this shape. */
export const readList = (repoDir: string): ThirdPartyList | undefined => {
  const file = LIST_FILE(repoDir);
  if (!existsSync(file)) return undefined;
  const parsed = ThirdPartyListSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  return parsed.success ? parsed.data : undefined;
};

/**
 * The list the trees give now: the npm trees read from this checkout, the Python packages from the locks,
 * asking PyPI (`lookup`) only for what the list on disk does not already hold.
 */
export const generateList = async (
  repoDir: string,
  corepackHome: string,
  lookup: PypiLookup = fetchPypi,
  github: GithubLookup = fetchGithubLicense,
): Promise<ThirdPartyList> => {
  const previous = readList(repoDir)?.packages ?? [];
  const python = await pythonEntries(readLocks(repoDir), previous, lookup, github);
  return assembleList(readNpmPackages(repoDir, corepackHome), python, BUNDLED_TOOLS);
};

/** Writes `list` to its file unless the file already holds exactly it; true when the file changed. */
export const writeList = (repoDir: string, list: ThirdPartyList): boolean => {
  const file = LIST_FILE(repoDir);
  const text = listText(list);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  writeFileSync(file, text);
  return true;
};

/**
 * Whether the file on disk is what the trees give, read without the network: a Python package the file lacks reads as unknown,
 * so the text differs and the list needs a rebuild.
 */
export const listIsCurrent = async (repoDir: string, corepackHome: string): Promise<boolean> => {
  const none = (): Promise<undefined> => Promise.resolve(undefined);
  const list = await generateList(repoDir, corepackHome, none, none);
  const file = LIST_FILE(repoDir);
  return (existsSync(file) ? readFileSync(file, 'utf8') : '') === listText(list);
};
