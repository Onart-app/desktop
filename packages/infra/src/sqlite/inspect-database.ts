import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

import { z } from 'zod';

import { readMigrations } from './migrate.ts';
import { STUDIO_MIGRATIONS_DIR } from './open-database.ts';

/**
 * What a look into a studio database found. `ok`: the counts. `newer`: it records a
 * migration this build does not know, so it was written by a newer Onart and must not be opened.
 * `unreadable`: it is not a database this build can read (one English line says why).
 */
export type DatabaseInspection =
  | { readonly kind: 'ok'; readonly projects: number; readonly frames: number }
  | { readonly kind: 'newer' }
  | { readonly kind: 'unreadable'; readonly message: string };

const AppliedSchema = z.array(z.object({ version: z.int().positive(), name: z.string() }));
const CountSchema = z.object({ count: z.int().min(0) });

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** One `COUNT(*)`; a table that does not exist yet (a database from before that migration) counts 0. */
const count = (db: DatabaseSync, sql: string): number => {
  try {
    return CountSchema.parse(db.prepare(sql).get()).count;
  } catch (error) {
    if (message(error).includes('no such table')) return 0;
    throw error;
  }
};

/** Whether the database records a migration this build does not have under the same number. */
const isNewer = (db: DatabaseSync, known: readonly { name: string }[]): boolean => {
  const applied = AppliedSchema.parse(
    db.prepare('SELECT version, name FROM schema_version ORDER BY version').all(),
  );
  return applied.some((row) => known[row.version - 1]?.name !== row.name);
};

/**
 * `file` as an SQLite URI that opens it immutable: SQLite then takes no locks and creates no
 * `-wal` / `-shm` files, so the folder is left exactly as it was. Nothing may have the file open
 * (a studio that crashed with an unchecked WAL shows its last checkpoint), which the caller checks.
 */
const immutableUri = (file: string): string => {
  const uri = pathToFileURL(file);
  uri.search = 'immutable=1';
  return uri.href;
};

/**
 * Looks into the studio database `file` without changing it (an immutable read-only connection): how many
 * projects and not-trashed frames it holds, or that it is newer than `migrationsDir` (the default
 * is this build's), the same test `openStudioDatabase` refuses a database by. Never creates the file
 * and never applies a migration. The caller checks first that no studio has the file open.
 */
export const inspectStudioDatabase = (
  file: string,
  migrationsDir: string = STUDIO_MIGRATIONS_DIR,
): DatabaseInspection => {
  const known = readMigrations(migrationsDir);
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(immutableUri(file), { readOnly: true });
    db.exec('PRAGMA busy_timeout = 2000');
    if (isNewer(db, known)) return { kind: 'newer' };
    return {
      kind: 'ok',
      projects: count(db, 'SELECT COUNT(*) AS count FROM projects'),
      frames: count(db, "SELECT COUNT(*) AS count FROM frames WHERE status = 'active'"),
    };
  } catch (error) {
    return { kind: 'unreadable', message: message(error) };
  } finally {
    db?.close();
  }
};
