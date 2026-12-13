import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readMigrations } from './migrate.ts';
import { openStudioDatabase } from './open-database.ts';
import { SHIPPED_MIGRATIONS } from './shipped-migrations.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-sqlite-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** Writes migration files into a fresh folder and returns it. */
const migrationsDir = (files: Record<string, string>): string => {
  const target = join(dir, 'migrations');
  mkdirSync(target, { recursive: true });
  for (const [name, sql] of Object.entries(files)) {
    writeFileSync(join(target, name), sql);
  }
  return target;
};

const versions = (file: string): unknown[] => {
  const db = new DatabaseSync(file);
  try {
    return db.prepare('SELECT version, name, applied_at FROM schema_version').all();
  } finally {
    db.close();
  }
};

const tables = (db: DatabaseSync): unknown[] =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name);

describe('openStudioDatabase', () => {
  it('creates the file in WAL mode and applies the shipped migrations once', () => {
    const file = join(dir, 'nested', 'studio.db');

    const first = openStudioDatabase({ file, clock });
    expect(first.applied).toEqual(SHIPPED_MIGRATIONS);
    expect(first.db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    expect(tables(first.db)).toEqual([
      'agent_calls',
      'assets',
      'board_cards',
      'board_notes',
      'board_sections',
      'collection_frames',
      'collections',
      'events',
      'frames',
      'helper_origins',
      'jobs',
      'llm_origins',
      'lora_origins',
      'lora_trigger_words',
      'model_origins',
      'pick_journal',
      'presets',
      'profiles',
      'projects',
      'schema_version',
      'spend_entries',
      'sqlite_sequence',
      'studio_meta',
      'threads',
      'turns',
      'workspaces',
    ]);
    first.close();

    const second = openStudioDatabase({ file, clock });
    expect(second.applied).toEqual([]);
    second.close();
    expect(versions(file)).toEqual(
      SHIPPED_MIGRATIONS.map((name, index) => ({
        version: index + 1,
        name,
        applied_at: '2026-10-16T12:00:00.000Z',
      })),
    );
  });

  it('leaves no write-ahead log behind when it closes, so the folder holds one whole file', () => {
    const file = join(dir, 'studio.db');
    const database = openStudioDatabase({ file, clock });
    database.db.exec('CREATE TABLE kept (id INTEGER); INSERT INTO kept VALUES (1)');
    database.close();

    const log = `${file}-wal`;
    expect(existsSync(log) ? statSync(log).size : 0).toBe(0);
    const again = new DatabaseSync(file);
    expect(again.prepare('SELECT id FROM kept').all()).toEqual([{ id: 1 }]);
    again.close();
  });

  it('applies only the new migrations after an upgrade', () => {
    const file = join(dir, 'studio.db');
    const one = { '001-a.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY);' };
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(one) }).close();

    const two = { ...one, '002-b.sql': 'CREATE TABLE b (id INTEGER PRIMARY KEY);' };
    const upgraded = openStudioDatabase({ file, clock, migrationsDir: migrationsDir(two) });

    expect(upgraded.applied).toEqual(['002-b']);
    upgraded.close();
  });

  it('rolls every pending migration back when one fails, and names it', () => {
    const file = join(dir, 'studio.db');
    const broken = migrationsDir({
      '001-a.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY);',
      '002-broken.sql': 'CREATE TABLE oops (;',
    });

    expect(() => openStudioDatabase({ file, clock, migrationsDir: broken })).toThrow(
      /Migration 002-broken failed/,
    );
    const db = new DatabaseSync(file);
    expect(tables(db)).toEqual([]);
    db.close();
  });

  it('runs a table rebuild with foreign keys off and rolls it back when it leaves a reference dangling', () => {
    const file = join(dir, 'studio.db');
    const parents = [
      '-- foreign-keys: off',
      'CREATE TABLE parent_next (id INTEGER PRIMARY KEY, label TEXT) STRICT;',
      'DROP TABLE parent;',
      'ALTER TABLE parent_next RENAME TO parent;',
    ];
    const base = {
      '001-a.sql':
        'CREATE TABLE parent (id INTEGER PRIMARY KEY) STRICT; CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent (id)) STRICT; INSERT INTO parent VALUES (1); INSERT INTO child VALUES (1, 1);',
    };
    const lost = migrationsDir({ ...base, '002-rebuild.sql': parents.join('\n') });

    expect(() => openStudioDatabase({ file, clock, migrationsDir: lost })).toThrow(
      /Migration 002-rebuild left 1 row/,
    );
    const rolledBack = new DatabaseSync(file);
    expect(tables(rolledBack)).toEqual([]);
    rolledBack.close();

    const kept = migrationsDir({
      ...base,
      '002-rebuild.sql': [
        ...parents.slice(0, 2),
        'INSERT INTO parent_next (id) SELECT id FROM parent;',
        ...parents.slice(2),
      ].join('\n'),
    });
    const rebuilt = openStudioDatabase({ file, clock, migrationsDir: kept });
    expect(rebuilt.db.prepare('SELECT label FROM parent').all()).toEqual([{ label: null }]);
    expect(rebuilt.db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    rebuilt.close();
  });

  it('checks the whole batch once when a marked migration sits beside unmarked ones', () => {
    const file = join(dir, 'studio.db');
    const batch = migrationsDir({
      '001-a.sql':
        'CREATE TABLE parent (id INTEGER PRIMARY KEY) STRICT; CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent (id)) STRICT; INSERT INTO child VALUES (1, 7);',
      '002-rebuild.sql':
        '-- foreign-keys: off\nCREATE TABLE other (id INTEGER PRIMARY KEY) STRICT;',
    });

    expect(() => openStudioDatabase({ file, clock, migrationsDir: batch })).toThrow(
      /Migration 002-rebuild left 1 row/,
    );
  });

  it('refuses a database written by a version that knows other migrations', () => {
    const file = join(dir, 'studio.db');
    const newer = {
      '001-a.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY);',
      '002-b.sql': 'CREATE TABLE b (id INTEGER PRIMARY KEY);',
    };
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(newer) }).close();
    rmSync(join(dir, 'migrations'), { recursive: true });
    const older = migrationsDir({ '001-a.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY);' });

    let caught: unknown;
    try {
      openStudioDatabase({ file, clock, migrationsDir: older });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect(caught).toMatchObject({
      code: 'CONFLICT',
      details: { migration: '002-b', reason: 'database-newer' },
    });
  });
});

/** Migrations `001-m1` … `00N-mN`, each making a table of its own. */
const upTo = (count: number): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `${String(index + 1).padStart(3, '0')}-m${String(index + 1)}.sql`,
      `CREATE TABLE t${String(index + 1)} (id INTEGER PRIMARY KEY);`,
    ]),
  );

const backupsOf = (): string[] => {
  try {
    return readdirSync(join(dir, 'backups')).sort();
  } catch {
    return [];
  }
};

/** A clock one minute later at each call of `tick`. */
const minutes = () => {
  let now = Date.parse('2026-10-16T12:00:00.000Z');
  return {
    clock: { now: () => new Date(now) } satisfies Clock,
    tick: () => {
      now += 60_000;
    },
  };
};

describe('openStudioDatabase copies the database before migrating', () => {
  it('makes one readable copy at the old schema when a migration is pending, and none for a new or a current one', () => {
    const file = join(dir, 'studio.db');
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(1)) }).close();
    expect(backupsOf()).toEqual([]); // a new database has nothing to return to

    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(2)) }).close();
    expect(backupsOf()).toEqual(['studio-1-20261016T120000Z.db']);
    const copy = new DatabaseSync(join(dir, 'backups', 'studio-1-20261016T120000Z.db'));
    try {
      expect(tables(copy)).toEqual(['schema_version', 't1']);
      expect(copy.prepare('SELECT COUNT(*) AS n FROM schema_version').get()).toEqual({ n: 1 });
    } finally {
      copy.close();
    }

    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(2)) }).close();
    expect(backupsOf()).toHaveLength(1); // nothing pending, no new copy
  });

  it('keeps the newest three copies and drops the oldest on the fourth', () => {
    const file = join(dir, 'studio.db');
    const { clock: later, tick } = minutes();
    for (let count = 1; count <= 5; count += 1) {
      openStudioDatabase({ file, clock: later, migrationsDir: migrationsDir(upTo(count)) }).close();
      tick();
    }

    expect(backupsOf()).toEqual([
      'studio-2-20261016T120200Z.db',
      'studio-3-20261016T120300Z.db',
      'studio-4-20261016T120400Z.db',
    ]);
  });

  it('does not count what a crash left mid-copy: it takes a whole copy and removes only that part', () => {
    const file = join(dir, 'studio.db');
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(1)) }).close();
    mkdirSync(join(dir, 'backups'));
    writeFileSync(join(dir, 'backups', 'studio-1-20261016T110000Z.db.part'), 'half a copy');
    writeFileSync(join(dir, 'backups', 'notes.part'), 'not ours');

    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(2)) }).close();

    expect(backupsOf()).toEqual(['notes.part', 'studio-1-20261016T120000Z.db']);
    expect(versions(join(dir, 'backups', 'studio-1-20261016T120000Z.db'))).toHaveLength(1);
  });

  it('stops the start with a typed reason when the copy cannot be made, and migrates nothing', () => {
    const file = join(dir, 'studio.db');
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(1)) }).close();
    writeFileSync(join(dir, 'backups'), 'a file where the folder should be');

    let caught: unknown;
    try {
      openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(2)) });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: 'INTERNAL', details: { reason: 'backup-failed' } });
    expect(versions(file)).toHaveLength(1);
  });

  it('takes a new dated copy before every run even when one at that schema stands, and keeps only the newest three', () => {
    const file = join(dir, 'studio.db');
    const { clock: later, tick } = minutes();
    openStudioDatabase({ file, clock: later, migrationsDir: migrationsDir(upTo(1)) }).close();
    mkdirSync(join(dir, 'backups'));
    // a copy at schema 1 stands already, and a file of the user's own beside the studio's copies
    writeFileSync(join(dir, 'backups', 'studio-1-20261016T110000Z.db'), 'an earlier copy');
    writeFileSync(join(dir, 'backups', 'studio-1-20261016T110100Z.db'), 'an earlier copy');
    writeFileSync(join(dir, 'backups', 'studio-1-20261016T110200Z.db'), 'an earlier copy');
    writeFileSync(join(dir, 'backups', 'my-own-notes.db'), 'not a studio copy');
    tick();

    openStudioDatabase({ file, clock: later, migrationsDir: migrationsDir(upTo(2)) }).close();

    expect(backupsOf()).toEqual([
      'my-own-notes.db',
      'studio-1-20261016T110100Z.db',
      'studio-1-20261016T110200Z.db',
      'studio-1-20261016T120100Z.db',
    ]);
    expect(versions(join(dir, 'backups', 'studio-1-20261016T120100Z.db'))).toHaveLength(1);
  });

  it('copies again on a retry over a migration that fails: the copies are alike, never more than three, none lost', () => {
    const file = join(dir, 'studio.db');
    const { clock: later, tick } = minutes();
    openStudioDatabase({ file, clock: later, migrationsDir: migrationsDir(upTo(1)) }).close();
    const broken = migrationsDir({ ...upTo(1), '002-broken.sql': 'NOT SQL;' });
    for (let start = 0; start < 5; start += 1) {
      tick();
      expect(() => openStudioDatabase({ file, clock: later, migrationsDir: broken })).toThrow();
    }

    expect(backupsOf()).toEqual([
      'studio-1-20261016T120300Z.db',
      'studio-1-20261016T120400Z.db',
      'studio-1-20261016T120500Z.db',
    ]);
    expect(versions(file)).toHaveLength(1);
    expect(versions(join(dir, 'backups', 'studio-1-20261016T120300Z.db'))).toHaveLength(1);
  });

  it('says the disk is full when the room is why the copy failed, and migrates nothing', () => {
    const file = join(dir, 'studio.db');
    openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(1)) }).close();
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called below with the database as `this`
    const prepare = DatabaseSync.prototype.prepare;
    const full = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      if (sql.startsWith('VACUUM INTO')) {
        throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
      }
      return prepare.call(this, sql);
    });
    let caught: unknown;
    try {
      openStudioDatabase({ file, clock, migrationsDir: migrationsDir(upTo(2)) });
    } catch (error) {
      caught = error;
    } finally {
      full.mockRestore();
    }

    expect(caught).toMatchObject({ code: 'INTERNAL', details: { reason: 'backup-no-room' } });
    expect(backupsOf()).toEqual([]);
    expect(versions(file)).toHaveLength(1);
  });
});

describe('readMigrations', () => {
  it('refuses a gap or a badly named file', () => {
    expect(() => readMigrations(migrationsDir({ '002-late.sql': '' }))).toThrow(/expected 001-/);
    rmSync(join(dir, 'migrations'), { recursive: true });
    expect(() => readMigrations(migrationsDir({ '001_Init.sql': '' }))).toThrow(AppError);
  });
});
