import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

import { renameRetryingSync } from '../files/rename-retrying.ts';
import { copyFailure, removeIfFree, vacuumCopy } from './database-copy.ts';

import type { Clock } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** The folder of the data folder that holds every copy of the database and the config. */
const BACKUPS = 'backups';

/** The names of the update's copies: `studio-update-<version>.db` and `config-update-<version>.json`. */
const COPY_NAME = /^(?:studio-update-.+\.db|config-update-.+\.json)(?:\.part)?$/;

/** A copy marked stale carries this suffix: a clean start of the new version put it out of use. */
const STALE = '.stale';

/** The files of the database the open leaves beside it. */
const DATABASE_SIDES = ['', '-wal', '-shm'] as const;

/** Where the copies of version `version` live in the data folder `dataDir`. */
const placesOf = (dataDir: string, version: string) => {
  const folder = join(dataDir, BACKUPS);
  const safe = version.replaceAll(/[^A-Za-z0-9.-]/g, '_');
  return {
    folder,
    database: join(folder, `studio-update-${safe}.db`),
    config: join(folder, `config-update-${safe}.json`),
    safe,
  };
};

/** Copies `from` to `to` through a `.part`, named only when whole. */
const copyWhole = (from: string, to: string): void => {
  const part = `${to}.part`;
  try {
    copyFileSync(from, part);
    renameRetryingSync(part, to);
  } catch (error) {
    removeIfFree(part);
    throw error;
  }
};

/**
 * The copies an update takes before the studio is stopped, one pair: the database by `VACUUM INTO` (a snapshot under the database's own
 * lock, so what a running write left is whole or absent) and `config.json` beside it (the settings file is replaced atomically, so it
 * is whole too), both named with `version`, the version that runs now. The copies of an earlier update are removed first: only one
 * pair is ever kept, and a stale one is never reused.
 * @throws {AppError} `INTERNAL`, `details.reason` `no-room` or `copy-failed`, the partial copy removed.
 */
export const takeUpdateCopies = (db: DatabaseSync, dataDir: string, version: string): void => {
  const places = placesOf(dataDir, version);
  try {
    mkdirSync(places.folder, { recursive: true });
    for (const name of readdirSync(places.folder)) {
      if (COPY_NAME.test(name.replace(STALE, ''))) removeIfFree(join(places.folder, name));
    }
    vacuumCopy(db, places.database);
    const config = join(dataDir, 'config.json');
    if (existsSync(config)) copyWhole(config, places.config);
  } catch (error) {
    throw copyFailure(
      error,
      {
        file: join(dataDir, 'studio.db'),
        copy: places.database,
        when: 'before installing the new version',
      },
      { full: 'no-room', other: 'copy-failed' },
    );
  }
};

/**
 * Moves the database `file` and its log files to `kept`, all or none: a log file left beside the database would be applied to the copy
 * that takes its place, and one left beside no database to the empty one the next start makes. A move that fails puts back what moved,
 * and so does a failure of `then` (the copy that takes the database's place).
 */
const putAside = (file: string, kept: string, then: () => void): void => {
  const moved: string[] = [];
  try {
    for (const side of DATABASE_SIDES) {
      if (existsSync(`${file}${side}`)) {
        renameRetryingSync(`${file}${side}`, `${kept}${side}`);
        moved.push(side);
      }
    }
    then();
  } catch (error) {
    for (const side of moved.toReversed()) renameRetryingSync(`${kept}${side}`, `${file}${side}`);
    throw error;
  }
};

/** What {@link restoreUpdateCopies} did. */
export interface UpdateRestore {
  /** Whether the copies were put back (false: no usable copy of that version stands, nothing was touched). */
  readonly restored: boolean;
  /** Where the database that failed was kept, when it was put aside. */
  readonly failedDatabase: string | undefined;
}

/**
 * Puts the copies of version `version` back as the database and the config: the database that failed (with its log files) and the
 * config the new version had are kept aside as `studio-failed-<version>-<stamp>.db` and `config-failed-<version>-<stamp>.json` in the
 * backups folder, never deleted, and the copies are copied over their places. A pair that a clean start marked stale is not used.
 */
export const restoreUpdateCopies = (
  dataDir: string,
  version: string,
  clock: Clock,
): UpdateRestore => {
  const places = placesOf(dataDir, version);
  if (!existsSync(places.database)) {
    return { restored: false, failedDatabase: undefined };
  }
  const stamp = clock
    .now()
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const kept = join(places.folder, `studio-failed-${places.safe}-${stamp}.db`);
  const file = join(dataDir, 'studio.db');
  putAside(file, kept, () => {
    copyWhole(places.database, file);
  });
  const config = join(dataDir, 'config.json');
  if (existsSync(places.config)) {
    if (existsSync(config)) {
      renameRetryingSync(config, join(places.folder, `config-failed-${places.safe}-${stamp}.json`));
    }
    copyWhole(places.config, config);
  }
  return { restored: true, failedDatabase: kept };
};

/** Marks the copies of version `version` stale: the new version started cleanly, so they are no way back and the next update copies afresh. */
export const markUpdateCopiesStale = (dataDir: string, version: string): void => {
  const places = placesOf(dataDir, version);
  for (const copy of [places.database, places.config]) {
    if (existsSync(copy)) renameSync(copy, `${copy}${STALE}`);
  }
};
