import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-14T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';
/** The name the first migration seeds the main workspace with: what a migration test reads back. */
const SEEDED_MAIN_NAME = 'Основний';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-workspace-order-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `030` copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '030') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

describe('migration 030-workspace-order', () => {
  it('flips the places to run from the highest and keeps the order on screen: «Основний» still first, a new workspace last', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    older.db.exec(`INSERT INTO workspaces (id, name, kind, position, created_at)
      VALUES ('wsp_1111111111', 'Work', 'normal', 1, '${AT}'),
             ('wsp_2222222222', 'Private', 'normal', 2, '${AT}')`);
    older.close();

    const upgraded = openStudioDatabase({ file, clock });
    const workspaces = makeSqliteWorkspaces(upgraded.db);

    expect(upgraded.applied).toEqual(shippedFrom('030-workspace-order'));
    expect(workspaces.list().map((one) => one.name)).toEqual([SEEDED_MAIN_NAME, 'Work', 'Private']);
    expect(workspaces.list()[0]?.id).toBe(MAIN_WORKSPACE_ID);
    // the lowest place less one stands last, as a new workspace takes it
    workspaces.insert({
      id: 'wsp_3333333333',
      name: 'New',
      kind: 'normal',
      position: -1,
      createdAt: AT,
      icon: null,
      color: null,
      folder: null,
      storageRoot: null,
    });
    expect(workspaces.list().map((one) => one.name)).toEqual([
      SEEDED_MAIN_NAME,
      'Work',
      'Private',
      'New',
    ]);
    upgraded.close();
  });
});
