import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { emptyFolder } from '@onart/infra';

import type { ScratchDirs } from './runtime-layout.ts';

/** A file of the server's TEMP this old is a leftover of a run that is long over. */
const TEMP_KEPT_MS = 86_400_000;
/** The process reader's compiler files this old are a crashed run's. */
const READER_KEPT_MS = 3_600_000;
/** What the node compile cache records of the app that filled it. */
const VERSION_MARK = '.onart-version';

/** What {@link sweepScratch} is told. */
export interface ScratchPlaces {
  readonly scratch: ScratchDirs;
  /** The process reader's own temp folder. */
  readonly readerDir: string;
  /** The app's version: the compile cache of another version is of no use. */
  readonly version: string;
  readonly now: number;
}

/** What a sweep of the scratch places removed, by place. */
export interface ScratchSwept {
  readonly tmp: number;
  readonly compileCache: number;
  readonly reader: number;
}

/**
 * The node compile cache is emptied once the app's version differs from the one that filled it: a new build compiles every file
 * again and the old entries are never read.
 */
const sweepCompileCache = async (dir: string, version: string): Promise<number> => {
  const mark = join(dir, VERSION_MARK);
  if ((await readFile(mark, 'utf8').catch(() => undefined))?.trim() === version) {
    return 0;
  }
  const removed = await emptyFolder(dir);
  await mkdir(dir, { recursive: true });
  await writeFile(mark, `${version}\n`);
  return removed;
};

/**
 * The owner of the places the studio's own processes write scratch files in: the server's TEMP (files older than a day go), the
 * node compile cache (emptied when the app's version changed) and the process reader's temp (a crashed run's files go). Only these
 * folders, never a folder of his; an entry that is held for the moment stays for the next start.
 */
export const sweepScratch = async (places: ScratchPlaces): Promise<ScratchSwept> => ({
  tmp: await emptyFolder(places.scratch.tmp, { before: places.now - TEMP_KEPT_MS }),
  compileCache: await sweepCompileCache(places.scratch.compileCache, places.version),
  reader: await emptyFolder(places.readerDir, { before: places.now - READER_KEPT_MS }),
});
