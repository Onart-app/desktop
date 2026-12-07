import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-04T12:00:00.000Z') };
const AT = '2026-10-01T10:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-soft-tombstone-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `project-soft-tombstone` (024), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '024') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

describe('migration 024-project-soft-tombstone', () => {
  it('adds the mark without touching a row: a live project and an old burial are not soft', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    older.db
      .exec(`INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id, position)
      VALUES ('prj_aaaaaaaaaa', 'live', 'live', 'E:\\live', '${AT}', '${MAIN_WORKSPACE_ID}', 2)`);
    older.db
      .exec(`INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id, deleted_at)
      VALUES ('prj_bbbbbbbbbb', '~deleted-prj_bbbbbbbbbb', 'gone', 'E:\\gone', '${AT}', '${MAIN_WORKSPACE_ID}', '${AT}')`);
    const before = older.db.prepare('SELECT * FROM projects ORDER BY rowid').all();
    older.close();

    const upgraded = openStudioDatabase({ file, clock });

    expect(upgraded.applied).toContain('024-project-soft-tombstone');
    expect(
      upgraded.db
        .prepare('SELECT * FROM projects ORDER BY rowid')
        .all()
        .map(({ soft_slug, ...row }) => {
          expect(soft_slug).toBeNull();
          return row;
        }),
    ).toEqual(before);
    const projects = makeSqliteProjects(upgraded.db);
    expect(projects.findSoftTombstone('prj_bbbbbbbbbb')).toBeUndefined();
    expect(projects.findTombstone('prj_bbbbbbbbbb')).toBeDefined();
    expect(upgraded.db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    upgraded.close();
  });
});
