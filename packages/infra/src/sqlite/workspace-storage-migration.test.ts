import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-30T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';
/** The name the first migration seeds the main workspace with: what a migration test reads back. */
const SEEDED_MAIN_NAME = 'Основний';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-workspace-storage-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `workspace-storage` (021), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '021') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

describe('migration 021-workspace-storage', () => {
  it('adds the two columns to a database with workspaces and projects in it, changing none of their rows', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    older.db.exec(
      `INSERT INTO workspaces (id, name, kind, position, created_at, icon, color)
       VALUES ('wsp_bbbbbbbbbb', 'Fern', 'normal', 1, '${AT}', 'camera', 'blue')`,
    );
    older.db.exec(
      `INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id)
       VALUES ('prj_aaaaaaaaaa', 'banner', 'banner', 'E:\\out\\banner', '${AT}', 'wsp_bbbbbbbbbb')`,
    );
    older.close();

    const upgraded = openStudioDatabase({ file, clock });

    expect(upgraded.applied).toEqual(shippedFrom('021-workspace-storage'));
    const workspaces = makeSqliteWorkspaces(upgraded.db).list();
    expect(
      workspaces.map((one) => [one.id, one.name, one.icon, one.folder, one.storageRoot]),
    ).toEqual([
      [MAIN_WORKSPACE_ID, SEEDED_MAIN_NAME, null, null, null],
      ['wsp_bbbbbbbbbb', 'Fern', 'camera', null, null],
    ]);
    expect(upgraded.db.prepare('SELECT output_root, workspace_id FROM projects').all()).toEqual([
      { output_root: 'E:\\out\\banner', workspace_id: 'wsp_bbbbbbbbbb' },
    ]);
    upgraded.close();
  });
});
