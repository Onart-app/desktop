import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-28T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';
/** The name the first migration seeds the main workspace with: what a migration test reads back. */
const SEEDED_MAIN_NAME = 'Основний';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-workspaces-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `workspaces` (016), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '016') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

/** One project with a row in every table that points at `projects`, written in the schema before workspaces. */
const populate = (file: string): void => {
  const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
  const run = (sql: string): void => {
    older.db.exec(sql);
  };
  run(`INSERT INTO projects (id, slug, name, output_root, created_at, pinned_at)
       VALUES ('prj_aaaaaaaaaa', 'fern', 'fern', 'E:\\out', '${AT}', '${AT}'),
              ('prj_bbbbbbbbbb', 'second', 'second', 'E:\\two', '${AT}', NULL)`);
  run(
    `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'main', '${AT}')`,
  );
  run(`INSERT INTO turns (id, project_id, thread_id, author, kind, job_ids, created_at)
       VALUES ('trn_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'lead', 'generate', '[]', '${AT}')`);
  run(`INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
       VALUES ('frm_aaaaaaaaaa', 'k', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'job_aaaaaaaaaa', 'active', 'a', '{}', '${AT}')`);
  run(`INSERT INTO assets (id, project_id, sha256, name, format, width, height, path, created_at)
       VALUES ('ast_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'h', 'n', 'png', 1, 1, 'E:\\out\\a.png', '${AT}')`);
  run(`INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, key, resolved, warnings, created_at)
       VALUES ('job_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'lead', 'm', 'txt2img', 1, 'done', 10, 0, 'k', '{}', '[]', '${AT}')`);
  run(`INSERT INTO pick_journal (frame_id, thread_id, action, author, at)
       VALUES ('frm_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'like', 'lead', '${AT}')`);
  run(`INSERT INTO events (type, at, data) VALUES ('project.created', '${AT}', '{}')`);
  older.close();
};

describe('migration 016-workspaces', () => {
  it('puts every project in «Основний» and keeps every foreign key that points at projects', () => {
    const file = join(dir, 'studio.db');
    populate(file);

    const upgraded = openStudioDatabase({ file, clock });
    const { db } = upgraded;

    expect(upgraded.applied).toEqual(shippedFrom('016-workspaces'));
    expect(db.prepare('SELECT id, name, kind, position FROM workspaces').all()).toEqual([
      { id: MAIN_WORKSPACE_ID, name: SEEDED_MAIN_NAME, kind: 'normal', position: 0 },
    ]);
    expect(
      db.prepare('SELECT id, workspace_id, pinned_at FROM projects ORDER BY id').all(),
    ).toEqual([
      { id: 'prj_aaaaaaaaaa', workspace_id: MAIN_WORKSPACE_ID, pinned_at: AT },
      { id: 'prj_bbbbbbbbbb', workspace_id: MAIN_WORKSPACE_ID, pinned_at: null },
    ]);
    // The rows of every child survive the rebuild and still name their project.
    for (const table of ['threads', 'turns', 'frames', 'assets', 'jobs']) {
      expect(
        db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id = 'prj_aaaaaaaaaa'`).get(),
      ).toEqual({ n: 1 });
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM pick_journal').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT workspace_id FROM events').all()).toEqual([{ workspace_id: null }]);
    // Nothing dangles, and the references are live: a project that does not exist cannot be named, nor a workspace.
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    const refused = (sql: string): void => {
      expect(() => {
        db.exec(sql);
      }).toThrow(/FOREIGN KEY/);
    };
    refused(
      `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_bbbbbbbbbb', 'prj_nope', 'x', '${AT}')`,
    );
    refused(
      `INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id) VALUES ('prj_cccccccccc', 'c', 'c', 'E:\\c', '${AT}', 'wsp_nope')`,
    );
    refused("DELETE FROM projects WHERE id = 'prj_aaaaaaaaaa'");
    upgraded.close();
  });
});
