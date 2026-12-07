import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import {
  makeUpdateRecord,
  openStudioDatabase,
  takeUpdateCopies,
  updatesFolderOf,
} from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openAfterUpdate } from './update-boot.ts';

import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

const CLOCK = { now: () => new Date('2026-12-06T10:00:00.000Z') };
const LOG = { error: () => undefined, warn: () => undefined } as unknown as Logger;

let dir: string;
let migrations: string;
const opened: StudioDatabase[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-boot-'));
  migrations = join(dir, 'migrations');
  mkdirSync(migrations);
  writeFileSync(join(migrations, '001-notes.sql'), 'CREATE TABLE notes (text TEXT NOT NULL);');
  writeFileSync(join(dir, 'config.json'), '{"network":{"port":9240}}');
});
afterEach(() => {
  for (const database of opened.splice(0)) database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const open = (): StudioDatabase => {
  const database = openStudioDatabase({
    file: join(dir, 'studio.db'),
    clock: CLOCK,
    migrationsDir: migrations,
  });
  opened.push(database);
  return database;
};

/** The state an update leaves behind when the studio is stopped for the installer: the copies, the record and the installers. */
const handedOver = async (): Promise<void> => {
  const database = open();
  database.db.prepare('INSERT INTO notes (text) VALUES (?)').run('before the update');
  takeUpdateCopies(database.db, dir, '0.1.0');
  database.close();
  opened.length = 0;
  const folder = updatesFolderOf(dir);
  mkdirSync(folder, { recursive: true });
  for (const name of ['Onart-Setup-0.0.9.exe', 'Onart-Setup-0.1.0.exe', 'Onart-Setup-0.2.0.exe']) {
    writeFileSync(join(folder, name), name);
  }
  // 0.1.0 was itself installed by an update, so its installer is the way back from 0.2.0
  const record = makeUpdateRecord(dir);
  await record.handed({
    from: '0.0.9',
    to: '0.1.0',
    installer: 'Onart-Setup-0.1.0.exe',
    previous: null,
  });
  await record.settle('started');
  const kept = await record.keptFor('0.1.0');
  await record.handed({
    from: '0.1.0',
    to: '0.2.0',
    installer: 'Onart-Setup-0.2.0.exe',
    previous: kept,
  });
};

const deps = (version: string, opening: () => StudioDatabase) => ({
  dataDir: dir,
  version,
  clock: CLOCK,
  log: LOG,
  open: opening,
});

describe('the first start after an update', () => {
  it('puts the copies back when its migration throws, keeps what failed aside, and fails typed so the window offers the way back', async () => {
    await handedOver();
    writeFileSync(join(dir, 'config.json'), '{"network":{"port":1}}');

    const failure = await openAfterUpdate(
      deps('0.2.0', () => {
        throw new AppError('INTERNAL', 'a migration threw');
      }),
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'migration-failed', restored: true },
    });
    expect(readFileSync(join(dir, 'config.json'), 'utf8')).toBe('{"network":{"port":9240}}');
    expect((await makeUpdateRecord(dir).read())?.state).toBe('failed');
    const restored = open();
    expect(restored.db.prepare('SELECT text FROM notes').all()).toEqual([
      { text: 'before the update' },
    ]);
  });

  it('marks the copies stale and keeps the previous installer, removing the older ones, once the database opens (the record the app window claimed is judged alike)', async () => {
    await handedOver();
    await makeUpdateRecord(dir).settle('claimed');

    const boot = await openAfterUpdate(deps('0.2.0', open));

    expect(boot.updated).toEqual({ from: '0.1.0', to: '0.2.0' });
    expect((await makeUpdateRecord(dir).read())?.state).toBe('started');
    expect(existsSync(join(dir, 'backups', 'studio-update-0.1.0.db.stale'))).toBe(true);
    expect(existsSync(join(updatesFolderOf(dir), 'Onart-Setup-0.2.0.exe'))).toBe(true);
    expect(existsSync(join(updatesFolderOf(dir), 'Onart-Setup-0.1.0.exe'))).toBe(true);
    expect(existsSync(join(updatesFolderOf(dir), 'Onart-Setup-0.0.9.exe'))).toBe(false);
  });

  it('is an ordinary start for any other version, touching nothing', async () => {
    await handedOver();

    const boot = await openAfterUpdate(deps('0.1.0', open));

    expect(boot.updated).toBeUndefined();
    expect((await makeUpdateRecord(dir).read())?.state).toBe('handed');
  });
});
