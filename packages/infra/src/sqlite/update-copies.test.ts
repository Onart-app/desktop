import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { markUpdateCopiesStale, restoreUpdateCopies, takeUpdateCopies } from './update-copies.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-12-06T10:00:00.000Z') };

let dir: string;
let database: StudioDatabase | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-copies-'));
  writeFileSync(join(dir, 'config.json'), '{"network":{"port":9240}}');
});
afterEach(() => {
  database?.close();
  database = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio database at `studio.db` that holds one row, `note`. */
const opened = (note: string): StudioDatabase => {
  const migrations = join(dir, 'm');
  rmSync(migrations, { recursive: true, force: true });
  mkdirSync(migrations);
  writeFileSync(join(migrations, '001-notes.sql'), 'CREATE TABLE notes (text TEXT NOT NULL);');
  const open = openStudioDatabase({
    file: join(dir, 'studio.db'),
    clock,
    migrationsDir: migrations,
  });
  open.db.prepare('INSERT INTO notes (text) VALUES (?)').run(note);
  return open;
};

const notesOf = (file: string): string[] => {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    return (copy.prepare('SELECT text FROM notes').all() as { text: string }[]).map(
      (row) => row.text,
    );
  } finally {
    copy.close();
  }
};

describe('the update’s copies', () => {
  it('put the database and the config back as the old version left them, keeping what failed aside, and stand down once stale', () => {
    database = opened('before');
    takeUpdateCopies(database.db, dir, '0.1.0');

    database.db.prepare('INSERT INTO notes (text) VALUES (?)').run('written by the new version');
    database.close();
    database = undefined;
    writeFileSync(join(dir, 'config.json'), '{"network":{"port":1}}');

    const restore = restoreUpdateCopies(dir, '0.1.0', clock);

    expect(restore.restored).toBe(true);
    expect(notesOf(join(dir, 'studio.db'))).toEqual(['before']);
    expect(readFileSync(join(dir, 'config.json'), 'utf8')).toBe('{"network":{"port":9240}}');
    expect(notesOf(restore.failedDatabase ?? '')).toEqual(['before', 'written by the new version']);
    expect(readdirSync(join(dir, 'backups'))).toContain(
      'config-failed-0.1.0-20261206T100000Z.json',
    );

    markUpdateCopiesStale(dir, '0.1.0');
    expect(restoreUpdateCopies(dir, '0.1.0', clock).restored).toBe(false);
    expect(existsSync(join(dir, 'backups', 'studio-update-0.1.0.db.stale'))).toBe(true);
  });

  it('leaves the database with its own log file when one of them cannot be put aside, never a log beside no database', () => {
    database = opened('before');
    takeUpdateCopies(database.db, dir, '0.1.0');
    database.close();
    database = undefined;
    writeFileSync(join(dir, 'studio.db-wal'), 'the log of the database that failed');
    // the place the log would go aside to is taken: its move fails after the database's own move
    mkdirSync(join(dir, 'backups', 'studio-failed-0.1.0-20261206T100000Z.db-wal'));

    expect(() => restoreUpdateCopies(dir, '0.1.0', clock)).toThrow();

    expect(existsSync(join(dir, 'studio.db'))).toBe(true);
    expect(readFileSync(join(dir, 'studio.db-wal'), 'utf8')).toBe(
      'the log of the database that failed',
    );
    expect(existsSync(join(dir, 'backups', 'studio-failed-0.1.0-20261206T100000Z.db'))).toBe(false);
  });
});
