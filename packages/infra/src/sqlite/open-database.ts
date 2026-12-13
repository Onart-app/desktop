import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { AppError } from '@onart/contracts';

import { copyFailure, removeIfFree, vacuumCopy } from './database-copy.ts';
import { appliedCount, applyMigrations, readMigrations } from './migrate.ts';

import type { Clock } from '@onart/core';

/**
 * The studio's own migrations as they lie in the source tree, next to this file: the default of
 * `openStudioDatabase` and the dev layout's folder. A bundle has no such folder beside its code;
 * the server passes the layout's `migrationsDir` instead.
 */
export const STUDIO_MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

/** The studio's database file in its data folder. */
export const STUDIO_DATABASE_FILE = 'studio.db';

/** An open studio database and what its opening changed. */
export interface StudioDatabase {
  readonly db: DatabaseSync;
  /** Migrations applied by this open, in order; empty when the schema was current. */
  readonly applied: string[];
  close(): void;
}

/**
 * The `file` of a database that lives in the process's memory and nowhere else (the anonymous session's): no folder is
 * made, and `temp_store` is memory, so a sort or a temp table cannot spill a row to a temp file.
 */
export const MEMORY_DATABASE = ':memory:';

/** Where the database lives and the clock that stamps `schema_version.applied_at`. */
export interface OpenDatabaseOptions {
  /** A path, or {@link MEMORY_DATABASE}. */
  file: string;
  clock: Clock;
  /** Overrides the shipped migrations (tests). */
  migrationsDir?: string;
}

/** How many copies of the database stay in `<data>\backups`; `pruneBackups` removes the older ones. */
const BACKUPS_KEPT = 3;

/** A copy taken before migrating: `studio-<schema it was taken at>-<UTC stamp>.db`. */
const BACKUP_NAME = /^studio-(\d+)-(\d{8}T\d{6}Z)\.db$/;

/** A copy being written, or one a crash cut short: it never counts as a copy, and the next start's copy step removes it. */
const UNFINISHED_BACKUP = /^studio-\d+-\d{8}T\d{6}Z\.db\.part$/;

/** The copies in `folder`, newest first. */
const copiesIn = (folder: string) =>
  readdirSync(folder)
    .map((name) => ({ name, match: BACKUP_NAME.exec(name) }))
    .filter((copy) => copy.match !== null)
    .map((copy) => ({
      name: copy.name,
      stamp: copy.match?.[2] ?? '',
      schema: Number(copy.match?.[1]),
    }))
    .sort((a, b) => b.stamp.localeCompare(a.stamp) || b.schema - a.schema);

/** Removes the copies in `folder` but the newest {@link BACKUPS_KEPT}. */
const pruneBackups = (folder: string): void => {
  for (const old of copiesIn(folder).slice(BACKUPS_KEPT)) {
    removeIfFree(join(folder, old.name));
  }
};

/** Removes what a copy that crashed left: a part is no copy, and it holds room the next one needs. */
const removeUnfinished = (folder: string): void => {
  for (const name of readdirSync(folder).filter((one) => UNFINISHED_BACKUP.test(one))) {
    removeIfFree(join(folder, name));
  }
};

/**
 * Copies the database with `VACUUM INTO <data>\backups\studio-<schema>-<stamp>.db` (a plain, readable SQLite file at the
 * schema `schema` it has now), written as a `.part` and named only when whole, so what a crash leaves never reads as a copy, then
 * keeps the newest three and removes the studio's own older ones. A copy is taken before every migration run, even when one at
 * this schema stands already: a migration that failed rolled back, so a retry's copy holds what the first held, and the
 * three newest are always the last three runs. A failed copy stops the start: migrating without one would leave a
 * migration that goes wrong with nothing to return to. `reason` is `backup-no-room` when the disk is full (the message says
 * so), else `backup-failed`.
 * @throws {AppError} `INTERNAL`, with the partial copy removed.
 */
const backupBeforeMigrating = (db: DatabaseSync, file: string, schema: number, clock: Clock) => {
  const folder = join(dirname(file), 'backups');
  const stamp = clock
    .now()
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const copy = join(folder, `studio-${String(schema)}-${stamp}.db`);
  try {
    mkdirSync(folder, { recursive: true });
    removeUnfinished(folder);
    vacuumCopy(db, copy);
  } catch (error) {
    throw copyFailure(
      error,
      { file, copy, when: 'before updating it' },
      { full: 'backup-no-room', other: 'backup-failed' },
    );
  }
  pruneBackups(folder);
};

/**
 * Opens (or creates) the studio database: WAL mode, foreign keys on, a busy timeout, then
 * every pending migration in one transaction. Foreign errors become an
 * `AppError` that names the file. A file database that already has a schema and migrations to apply is copied first
 * (`backupBeforeMigrating`); a new one has nothing to return to, and a current one changes nothing.
 */
export const openStudioDatabase = ({
  file,
  clock,
  migrationsDir = STUDIO_MIGRATIONS_DIR,
}: OpenDatabaseOptions): StudioDatabase => {
  const migrations = readMigrations(migrationsDir);
  let db: DatabaseSync;
  try {
    if (file === MEMORY_DATABASE) {
      db = new DatabaseSync(file);
      db.exec('PRAGMA temp_store = MEMORY');
    } else {
      mkdirSync(dirname(file), { recursive: true });
      db = new DatabaseSync(file);
    }
    db.exec('PRAGMA journal_mode = WAL');
    // a deleted row is overwritten, not left in free pages: the anonymous session's purge leaves no copy
    db.exec('PRAGMA secure_delete = ON');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `Cannot open the studio database ${file}: ${error instanceof Error ? error.message : String(error)}`,
      { details: { file }, cause: error },
    );
  }
  try {
    const schema = appliedCount(db);
    if (file !== MEMORY_DATABASE && schema > 0 && schema < migrations.length) {
      backupBeforeMigrating(db, file, schema, clock);
    }
    const applied = applyMigrations(db, migrations, clock);
    return {
      db,
      applied,
      close: () => {
        try {
          // the log goes back into the file, so a folder the studio leaves holds one whole file and an empty log
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        } catch {
          // a checkpoint that cannot finish (a reader holds the log) is left to the close below, which checkpoints too
        } finally {
          db.close();
        }
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
};
