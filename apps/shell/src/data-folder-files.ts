/**
 * The real data-folder ports over `node:fs`: {@link nodeDataFolderLook} reads the pointer
 * and finds or makes the data folder synchronously (the main script's first tick);
 * {@link nodeDataFolderFiles} makes folders and writes the pointer atomically (a temp file in the same
 * folder, then a rename), so a crash or a full disk leaves the old pointer whole; it also reads the shell's small files back. Tested on temp dirs.
 */
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';

import type { DataFolderFilesPort, DataFolderLookPort } from './ports.ts';

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/** The start-up look for the data folder on this PC's disks, synchronous. */
export const nodeDataFolderLook = (): DataFolderLookPort => ({
  home: homedir(),
  readText: (file) => {
    try {
      return readFileSync(file, 'utf8');
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  },
  isFolder: (path) => {
    try {
      return statSync(path).isDirectory();
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },
  isFile: (path) => {
    try {
      return statSync(path).isFile();
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },
  makeFolder: (path) => {
    mkdirSync(path, { recursive: true });
  },
});

/** The data-folder writes on this PC's disks. */
export const nodeDataFolderFiles = (): DataFolderFilesPort => ({
  makeFolder: async (path) => {
    await mkdir(path, { recursive: true });
  },
  writeAtomic: async (file, text) => {
    const temp = `${file}.${String(process.pid)}.tmp`;
    try {
      await writeFile(temp, text, 'utf8');
      await rename(temp, file);
    } finally {
      // After a good rename the temp name is gone; after a failure it is ours to clean up.
      await rm(temp, { force: true });
    }
  },
  readText: async (file) => {
    try {
      return await readFile(file, 'utf8');
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  },
  exists: async (file) => {
    try {
      await stat(file);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },
});
