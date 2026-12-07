import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-02T12:00:00.000Z') };
const AT = '2026-10-01T10:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-trashed-at-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `frame-trashed-at` (023), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '023') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

/** Frames as an older studio holds them: row order 1..6; 2, 3, 5 and 6 are trashed; 5 was made before 3 (kept from elsewhere). */
const populate = (older: StudioDatabase): void => {
  older.db.exec(`INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id)
    VALUES ('prj_aaaaaaaaaa', 'p', 'p', 'E:\\p', '${AT}', '${MAIN_WORKSPACE_ID}')`);
  older.db.exec(
    `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'main', '${AT}')`,
  );
  const rows = [
    [1, 'active', '2026-09-01T10:00:00.000Z'],
    [2, 'trashed', '2026-09-02T10:00:00.250Z'],
    [3, 'trashed', '2026-09-03T10:00:00.999Z'],
    [4, 'active', '2026-09-04T10:00:00.000Z'],
    [5, 'trashed', '2026-09-01T08:00:00.000Z'],
    [6, 'trashed', '2026-09-06T10:00:00.000Z'],
  ] as const;
  for (const [n, status, createdAt] of rows) {
    older.db
      .exec(`INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
      VALUES ('frm_000000000${String(n)}', 'k${String(n)}', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', '', '${status}', 'n${String(n)}', '{}', '${createdAt}')`);
  }
};

const trashOrder = (db: StudioDatabase['db']): unknown[] =>
  db
    .prepare("SELECT id FROM frames WHERE status = 'trashed' ORDER BY rowid DESC")
    .all()
    .map((row) => row.id);

describe('migration 023-frame-trashed-at', () => {
  it('gives the rows in the trash the time they were made, keeps their order, and leaves the rest null', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    populate(older);
    const before = older.db
      .prepare('SELECT id, status, position, data, card_id FROM frames ORDER BY rowid')
      .all();
    const order = trashOrder(older.db);
    older.close();

    const upgraded = openStudioDatabase({ file, clock });

    expect(upgraded.applied).toContain('023-frame-trashed-at');
    expect(
      upgraded.db
        .prepare('SELECT id, status, position, data, card_id FROM frames ORDER BY rowid')
        .all(),
    ).toEqual(before);
    expect(upgraded.db.prepare('SELECT id, trashed_at FROM frames ORDER BY rowid').all()).toEqual([
      { id: 'frm_0000000001', trashed_at: null },
      { id: 'frm_0000000002', trashed_at: Date.parse('2026-09-02T10:00:00.250Z') },
      { id: 'frm_0000000003', trashed_at: Date.parse('2026-09-03T10:00:00.999Z') },
      { id: 'frm_0000000004', trashed_at: null },
      // made before row 3: it takes row 3's time, so its place in row order stays
      { id: 'frm_0000000005', trashed_at: Date.parse('2026-09-03T10:00:00.999Z') },
      { id: 'frm_0000000006', trashed_at: Date.parse('2026-09-06T10:00:00.000Z') },
    ]);
    const listed = upgraded.db
      .prepare(
        "SELECT id FROM frames WHERE status = 'trashed' ORDER BY COALESCE(trashed_at, 0) DESC, rowid DESC",
      )
      .all()
      .map((row) => row.id);
    expect(listed).toEqual(order);
    expect(upgraded.db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    upgraded.close();
  });
});
