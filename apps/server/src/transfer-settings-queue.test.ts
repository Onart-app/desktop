/**
 * A settings import on a studio whose settings take a write while the import waits for its turn: the import's plan is made from the
 * settings as they stand when its own write runs, so what was written meanwhile is never overwritten.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeSqliteEventBus, openStudioDatabase, randomIds, systemClock } from '@onart/infra';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { buildSettings } from './settings.ts';
import { buildTransfer } from './transfer.ts';

import type { SettingsStore } from './settings.ts';

let base: string;
const closers: (() => void)[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-transfer-queue-'));
});
afterEach(() => {
  for (const close of closers.splice(0)) {
    close();
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * A studio's settings and transfer on their own data dir with `config` as its file. `meanwhile` runs when the import hands its write to the
 * settings: a write made after the import read what it needed and before its own turn.
 */
const open = async (
  name: string,
  config: object,
  meanwhile?: (settings: SettingsStore) => Promise<unknown>,
) => {
  const dataDir = join(base, name);
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify(config));
  const layout = runtimeLayout();
  const database = openStudioDatabase({
    file: join(dataDir, 'studio.db'),
    clock: systemClock,
    migrationsDir: layout.migrationsDir,
  });
  closers.push(() => {
    database.close();
  });
  const bus = makeSqliteEventBus({ db: database.db, clock: systemClock });
  const own = buildSettings(await loadConfig({ dataDir, port: 0 }), bus, {
    layout,
    interfaces: () => ({}),
  });
  const settings: SettingsStore = {
    ...own,
    replaceSections: async (plan, author) => {
      await meanwhile?.(own);
      return own.replaceSections(plan, author);
    },
  };
  const transfer = buildTransfer({
    db: database.db,
    dataDir,
    settings,
    bus,
    galleryMove: { guard: (work) => work() },
    ids: randomIds,
    version: 'test',
    stopping: new AbortController().signal,
    log: pino({ level: 'silent' }),
  });
  return { dataDir, transfer };
};

const configOf = (dataDir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as Record<string, unknown>;

describe('a settings import', () => {
  it('keeps a server connected while it waited for its turn, and still brings the file’s settings', async () => {
    const address = 'http://10.0.0.7:8080/v1';
    const a = await open('a', { llm: { source: 'external', temperature: 0.9 } });
    const { file } = await a.transfer.exportSettings({ folder: join(base, 'moved') });
    const b = await open('b', { llm: { source: 'external' } }, (settings) =>
      settings.set({ llm: { baseUrl: address } }),
    );

    const done = await b.transfer.importSettings({ file: file.win });

    expect(done.changes).toContain('llm');
    expect(configOf(b.dataDir).llm).toMatchObject({
      temperature: 0.9,
      servers: [{ id: 'llm-1', address }],
      active: 'llm-1',
    });
  });
});
