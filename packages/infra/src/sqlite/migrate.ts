import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { z } from 'zod';

import type { Clock } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** One numbered migration: the file `NNN-name.sql`. */
export interface Migration {
  version: number;
  /** The file name without `.sql`, e.g. `001-studio-meta`; stored in `schema_version`. */
  name: string;
  sql: string;
}

/**
 * The first line of a migration that rebuilds a table other tables point at (SQLite's way to add a `NOT NULL REFERENCES`
 * column): the runner turns foreign keys off for the run, which a statement inside a transaction cannot, and checks
 * `PRAGMA foreign_key_check` after it, so a rebuild that loses a reference rolls back.
 */
const FOREIGN_KEYS_OFF = '-- foreign-keys: off';

const FILE_NAME = /^(\d{3})-[a-z0-9]+(?:-[a-z0-9]+)*\.sql$/;

const AppliedRowsSchema = z.array(z.object({ version: z.int().positive(), name: z.string() }));

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Reads the migrations of `dir` in order. Every `.sql` file must be named `NNN-name.sql`
 * and the numbers must run 001, 002, … without gaps, or the studio refuses to start.
 */
export const readMigrations = (dir: string): Migration[] => {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  return files.map((file, index) => {
    const match = FILE_NAME.exec(file);
    const version = Number(match?.[1]);
    if (match === null || version !== index + 1) {
      throw new AppError(
        'INTERNAL',
        `Migration ${file} in ${dir}: expected ${String(index + 1).padStart(3, '0')}-<kebab-name>.sql`,
        { details: { dir, file } },
      );
    }
    return {
      version,
      name: file.slice(0, -'.sql'.length),
      sql: readFileSync(join(dir, file), 'utf8'),
    };
  });
};

/** Refuses a database whose recorded migrations differ from the code's (renamed or newer). */
const checkApplied = (applied: z.infer<typeof AppliedRowsSchema>, migrations: Migration[]) => {
  for (const row of applied) {
    const known = migrations[row.version - 1];
    if (known?.name !== row.name) {
      throw new AppError(
        'CONFLICT',
        `The database has migration ${row.name}, which this studio does not know: it was written by a newer or different version`,
        { details: { migration: row.name, reason: 'database-newer' } },
      );
    }
  }
};

/**
 * Applies the pending migrations inside one transaction and records each in
 * `schema_version` (version, name, applied_at). Returns the names it applied — empty when
 * the database is current, so a restart is a no-op. A failing migration rolls back all of
 * them. A batch holding a marked migration (see {@link FOREIGN_KEYS_OFF}) runs with foreign keys off and is checked once, after
 * its last migration.
 */
export const applyMigrations = (
  db: DatabaseSync,
  migrations: Migration[],
  clock: Clock,
): string[] => {
  const rebuilding = migrations.slice(appliedCount(db)).filter(rebuilds);
  const wasOn = rebuilding.length > 0 && foreignKeysAreOn(db);
  if (wasOn) {
    db.exec('PRAGMA foreign_keys = OFF');
  }
  try {
    const before = rebuilding.length > 0 ? danglingRows(db) : 0;
    return applyInTransaction(db, migrations, clock, { rebuilding, before });
  } finally {
    if (wasOn) {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
};

const rebuilds = (migration: Migration): boolean => migration.sql.startsWith(FOREIGN_KEYS_OFF);

const foreignKeysAreOn = (db: DatabaseSync): boolean =>
  db.prepare('PRAGMA foreign_keys').get()?.foreign_keys === 1;

/** How many migrations `schema_version` already records (0 for a database that has none yet). */
export const appliedCount = (db: DatabaseSync): number => {
  const table = db
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE name = 'schema_version'")
    .get();
  return table === undefined
    ? 0
    : z.object({ n: z.int() }).parse(db.prepare('SELECT COUNT(*) AS n FROM schema_version').get())
        .n;
};

/** How many rows name a parent that is not there (`PRAGMA foreign_key_check`). */
const danglingRows = (db: DatabaseSync): number =>
  db.prepare('PRAGMA foreign_key_check').all().length;

/** What a batch with a marked migration is checked against: those migrations and the dangling rows before the batch. */
interface Rebuild {
  rebuilding: readonly Migration[];
  before: number;
}

/**
 * Fails when a batch with a rebuild left more rows naming a parent that is not there than the database had before it: a
 * reference that was already broken is not the rebuild's to refuse.
 */
const assertNoNewDangling = (db: DatabaseSync, { rebuilding, before }: Rebuild): void => {
  const after = danglingRows(db);
  if (after > before) {
    const names = rebuilding.map((migration) => migration.name);
    throw new AppError(
      'INTERNAL',
      `Migration ${names.join(', ')} left ${String(after - before)} row(s) with a foreign key that names nothing`,
      { details: { migrations: names, before, after } },
    );
  }
};

const applyInTransaction = (
  db: DatabaseSync,
  migrations: Migration[],
  clock: Clock,
  rebuild: Rebuild,
): string[] => {
  db.exec('BEGIN IMMEDIATE');
  let current = '';
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT',
    );
    const applied = AppliedRowsSchema.parse(
      db.prepare('SELECT version, name FROM schema_version ORDER BY version').all(),
    );
    checkApplied(applied, migrations);
    const pending = migrations.slice(applied.length);
    const record = db.prepare(
      'INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)',
    );
    for (const migration of pending) {
      current = migration.name;
      db.exec(migration.sql);
      record.run(migration.version, migration.name, clock.now().toISOString());
    }
    if (rebuild.rebuilding.length > 0) {
      assertNoNewDangling(db, rebuild);
    }
    db.exec('COMMIT');
    return pending.map((migration) => migration.name);
  } catch (error) {
    if (db.isTransaction) {
      db.exec('ROLLBACK');
    }
    if (error instanceof AppError) {
      throw error;
    }
    const where = current === '' ? 'Reading schema_version' : `Migration ${current}`;
    throw new AppError('INTERNAL', `${where} failed: ${message(error)}`, {
      details: current === '' ? {} : { migration: current },
      cause: error,
    });
  }
};
