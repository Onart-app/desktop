import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-02T12:00:00.000Z') };
const AT = '2026-10-01T10:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-frame-cards-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `frame-cards` (022), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '022') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

/** Three active frames and a trashed one in a project, as an older studio holds them; the third was moved in (an older row id). */
const populate = (older: StudioDatabase): void => {
  older.db.exec(`INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id)
    VALUES ('prj_aaaaaaaaaa', 'p', 'p', 'E:\\p', '${AT}', '${MAIN_WORKSPACE_ID}')`);
  older.db.exec(
    `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'main', '${AT}')`,
  );
  for (const [n, status] of [
    [1, 'active'],
    [2, 'trashed'],
    [3, 'active'],
    [4, 'active'],
  ] as const) {
    older.db
      .exec(`INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
      VALUES ('frm_000000000${String(n)}', 'k${String(n)}', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', '', '${status}', 'n${String(n)}', '{}', '${AT}')`);
  }
  older.db.exec("UPDATE frames SET vote = 'like', comment = 'kept' WHERE id = 'frm_0000000003'");
};

const insertRaw = (
  db: StudioDatabase['db'],
  id: string,
  cardId: string | null,
  main: 0 | 1,
): void => {
  db.prepare(
    `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at, card_id, is_main)
     VALUES (?, ?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', '', 'active', ?, '{}', ?, ?, ?)`,
  ).run(id, `k${id}`, `n${id}`, AT, cardId, main);
};

describe('migration 022-frame-cards', () => {
  it('makes every frame its own main card and changes nothing else on screen', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    populate(older);
    const before = older.db
      .prepare(
        'SELECT id, status, position, vote, comment FROM frames ORDER BY position DESC, rowid DESC',
      )
      .all();
    older.close();

    const upgraded = openStudioDatabase({ file, clock });

    expect(upgraded.applied).toEqual(shippedFrom('022-frame-cards'));
    expect(
      upgraded.db
        .prepare(
          'SELECT id, status, position, vote, comment FROM frames ORDER BY position DESC, rowid DESC',
        )
        .all(),
    ).toEqual(before);
    expect(
      upgraded.db.prepare('SELECT id, card_id, is_main FROM frames ORDER BY rowid').all(),
    ).toEqual(
      [1, 2, 3, 4].map((n) => ({
        id: `frm_000000000${String(n)}`,
        card_id: `frm_000000000${String(n)}`,
        is_main: 1,
      })),
    );
    upgraded.close();
  });

  it('allows one main per card, any number of versions, and many rows with no card', () => {
    const database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    populate(database);

    // frames 1-4 were written with no card: all mains, and none of them meets the index
    insertRaw(database.db, 'frm_0000000005', 'crd_0000000001', 1);
    insertRaw(database.db, 'frm_0000000006', 'crd_0000000001', 0);
    insertRaw(database.db, 'frm_0000000007', 'crd_0000000001', 0);

    expect(() => {
      insertRaw(database.db, 'frm_0000000008', 'crd_0000000001', 1);
    }).toThrow(/UNIQUE constraint failed/);
    expect(() => {
      database.db.prepare('UPDATE frames SET is_main = 2 WHERE id = ?').run('frm_0000000006');
    }).toThrow(/CHECK constraint failed/);
    database.close();
  });
});
