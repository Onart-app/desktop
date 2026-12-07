import { createHash } from 'node:crypto';
import { readdir, readFile, rm, rmdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { AppError, sameFolder } from '@onart/contracts';

import { newTally, nodeWalkFs, walkFolder } from '../../disk/folder-walk.ts';
import { readEngineInstall, trackedEngineEntries } from '../engine-install.ts';
import { readFileList } from './engine-pins.ts';
import { HOME_UV_CACHE } from './helpers.ts';
import { engineLayout } from './layout.ts';
import { NODE_LIST_FILE } from './node-list.ts';
import { resourceFiles } from './resources.ts';
import { isWorkFolder, WORK_MARKER } from './work-marker.ts';

import type { BuildLeft } from '@onart/core';

/** Python's bytecode folder: written into ComfyUI's checkout by its runs, never a file of his. */
const BYTECODE_DIR = '__pycache__';

/** Whether `path` holds exactly the listed file's bytes: its size, then its sha256. */
const holdsListed = async (
  path: string,
  file: { readonly size: number; readonly sha256: string },
): Promise<boolean> => {
  const facts = await stat(path).catch(() => undefined);
  if (facts?.isFile() !== true || facts.size !== file.size) {
    return false;
  }
  return (
    createHash('sha256')
      .update(await readFile(path))
      .digest('hex') === file.sha256
  );
};

/** The bytecode folders under `dir`, at any depth. */
const bytecodeFolders = async (dir: string): Promise<string[]> => {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) {
      const path = join(dir, entry.name);
      found.push(...(entry.name === BYTECODE_DIR ? [path] : await bytecodeFolders(path)));
    }
  }
  return found;
};

/**
 * What of ComfyUI's checkout the install put there: each file of the pinned list for the record's commit that still holds the
 * bytes it was unpacked with, and the bytecode its runs wrote. Anything else stays: a model or node pack he put in, a file he
 * changed, his input, output and user folders. A commit whose list the app no longer ships leaves the checkout whole.
 */
const checkoutEntries = async (home: string, resources: string): Promise<string[]> => {
  const { comfyDir } = engineLayout(home);
  const list = await readEngineInstall(home)
    .then((install) => readFileList(resources, install.comfyuiCommit))
    .catch(() => undefined); // no list to clear by: the checkout stays whole, which deletes nothing of his
  if (list === undefined) {
    return [];
  }
  const listed: string[] = [];
  for (const file of list.files) {
    const path = join(comfyDir, ...file.path.split('/'));
    if (await holdsListed(path, file)) {
      listed.push(path);
    }
  }
  return [...listed, ...(await bytecodeFolders(comfyDir))];
};

/** Whether `path` lies below `home` (never `home` itself): the clear touches nothing else. */
export const below = (home: string, path: string): boolean => {
  const from = relative(resolve(home), resolve(path));
  return from !== '' && !from.startsWith('..') && !isAbsolute(from);
};

/** Removes `folder` and the folders below it that hold no file, bottom up; answers how many files remain under it. */
export const pruneEmpty = async (folder: string): Promise<number> => {
  const names = await readdir(folder, { withFileTypes: true }).catch(() => []);
  let files = 0;
  for (const entry of names) {
    files += entry.isDirectory() ? await pruneEmpty(join(folder, entry.name)) : 1;
  }
  if (files === 0) {
    await rmdir(folder).catch(() => undefined); // a folder that cannot go (in use, or filled meanwhile) stays and is counted by its files
  }
  return files;
};

/**
 * The entries the clear deletes: what the install made in the home (the venv, the managed Python, the cache, the model paths file,
 * the record) and the files of ComfyUI's checkout it unpacked and nobody changed; and, where the home is a copy of the app's
 * resources, the install record's own list (with the node packs it fetched) and the files the install copies from the resources.
 * A home that IS the resources (a repo checkout) keeps those files. Every entry is named before the first goes.
 */
const ownedEntries = async (home: string, resources: string): Promise<string[]> => {
  const layout = engineLayout(home);
  const checkout = await checkoutEntries(home, resources);
  const copied = sameFolder(resolve(resources), resolve(home))
    ? []
    : [
        ...(await trackedEngineEntries(home)),
        ...(await resourceFiles(resources)).map((file) => join(home, file)),
      ];
  return [
    ...copied,
    layout.venvDir,
    layout.pythonDir,
    layout.cacheDir,
    join(home, HOME_UV_CACHE), // the studio's own uv cache, when an install used none of his
    layout.modelPaths,
    join(home, NODE_LIST_FILE),
    layout.installLock,
    join(home, WORK_MARKER),
    ...checkout,
    layout.installRecord,
  ];
};

/**
 * Clears the old engine home of what the install put there, by the file list its record keeps, the pinned list of ComfyUI's files
 * and the files the app shipped into it (never a delete of the folder as a whole), then the folders that are left empty. A file the
 * user put in the home or changed there stays. The install record goes last, so a stop in the middle leaves a list for the next try.
 * Only entries below `home` are touched, and a link is removed, never followed. Answers how many files stayed in the home.
 * @throws {AppError} `ENGINE_UNAVAILABLE` when the home has no usable install record: nothing is deleted then.
 */
export const clearEngineHome = async (home: string, resources: string): Promise<number> => {
  for (const entry of await ownedEntries(home, resources)) {
    if (below(home, entry)) {
      await rm(entry, { recursive: true, force: true });
    }
  }
  return pruneEmpty(home);
};

/**
 * Removes an old ComfyUI build (a home built aside, no longer in force) by its install record: {@link clearEngineHome}, which takes
 * what the install put there and leaves what he added, then the folder itself when nothing of his is left; the record goes with the
 * rest. A folder with no record but our work mark ({@link isWorkFolder}: an aside build stopped half-way, new from its first file)
 * goes whole. Answers what stayed (`{ files: 0, bytes: 0 }`: the folder is gone), or `undefined` for a folder with neither, which is
 * not a build of this studio: nothing is deleted then. The caller has judged that the build is not in force and no install runs.
 */
export const removeEngineBuild = async (
  home: string,
  resources: string,
): Promise<BuildLeft | undefined> => {
  try {
    await readEngineInstall(home);
  } catch (error) {
    if (error instanceof AppError && error.code === 'ENGINE_UNAVAILABLE') {
      if (!(await isWorkFolder(home))) {
        return undefined;
      }
      await rm(home, { recursive: true, force: true });
      return { files: 0, bytes: 0 };
    }
    throw error;
  }
  return builtLeft(home, await clearEngineHome(home, resources));
};

/** What stayed in a build folder after its clear: `files` are those that remain, `bytes` the size of them (none when the folder is gone). */
export const builtLeft = async (folder: string, files: number): Promise<BuildLeft> => {
  if (files === 0) {
    return { files: 0, bytes: 0 };
  }
  const tally = newTally();
  await walkFolder(folder, tally, { fs: nodeWalkFs, signal: new AbortController().signal });
  return { files, bytes: tally.bytes };
};
