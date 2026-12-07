import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-12-06T12:00:00.000Z') };
const AT = '2026-12-01T10:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-author-user-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `034`, copied to a folder of their own: the schema of a studio that still stores the old name. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '034') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

/** A prompt that quotes the old pair of an author key: text a person typed, which the migration must not touch. */
const TYPED = '{"author":"lead"} as typed';

describe('migration 034-author-user', () => {
  it('renames the user author in every column and record that holds one, and leaves agents and typed text alone', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    const { db } = older;
    db.exec(`INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id)
      VALUES ('prj_aaaaaaaaaa', 'p', 'p', 'E:\\p', '${AT}', '${MAIN_WORKSPACE_ID}')`);
    db.exec(
      `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'main', '${AT}')`,
    );
    for (const [n, author] of [
      [1, 'lead'],
      [2, 'agent:scout'],
    ] as const) {
      db.prepare(
        `INSERT INTO turns (id, project_id, thread_id, author, kind, request, job_ids, created_at)
         VALUES (?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', ?, 'generate', ?, '[]', ?)`,
      ).run(`trn_000000000${String(n)}`, author, JSON.stringify({ author, prompt: TYPED }), AT);
      db.prepare(
        `INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, key, resolved, warnings, created_at)
         VALUES (?, ?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', ?, 'm', 'txt2img', 1, 'done', 10, 0, 'k', '{}', '[]', ?)`,
      ).run(`job_000000000${String(n)}`, `trn_000000000${String(n)}`, author, AT);
      db.prepare(
        `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
         VALUES (?, ?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', ?, '', 'active', ?, ?, ?)`,
      ).run(
        `frm_000000000${String(n)}`,
        `k${String(n)}`,
        `trn_000000000${String(n)}`,
        `n${String(n)}`,
        JSON.stringify({ author, prompt: TYPED }),
        AT,
      );
      db.prepare(
        `INSERT INTO pick_journal (frame_id, thread_id, action, author, at) VALUES (?, 'thr_aaaaaaaaaa', 'like', ?, ?)`,
      ).run(`frm_000000000${String(n)}`, author, AT);
      db.prepare(
        `INSERT INTO board_notes (id, workspace_id, x, y, text, author, created_at, updated_at) VALUES (?, ?, 0, 0, 'note', ?, ?, ?)`,
      ).run(`not_000000000${String(n)}`, MAIN_WORKSPACE_ID, author, AT, AT);
      db.prepare('INSERT INTO events (type, at, data) VALUES (?, ?, ?)').run(
        'pick.changed',
        AT,
        JSON.stringify({ data: { author } }),
      );
    }
    older.close();

    const upgraded = openStudioDatabase({ file, clock });
    expect(upgraded.applied).toEqual(shippedFrom('034-author-user'));
    const authors = (sql: string): unknown[] =>
      upgraded.db
        .prepare(sql)
        .all()
        .map((row) => Object.values(row)[0]);
    const both = ['user', 'agent:scout'];
    expect(authors('SELECT author FROM turns ORDER BY id')).toEqual(both);
    expect(authors('SELECT author FROM jobs ORDER BY id')).toEqual(both);
    expect(authors('SELECT author FROM pick_journal ORDER BY seq')).toEqual(both);
    expect(authors('SELECT author FROM board_notes ORDER BY id')).toEqual(both);
    for (const sql of [
      'SELECT data FROM frames ORDER BY id',
      'SELECT request FROM turns ORDER BY id',
    ]) {
      const records = authors(sql).map(
        (text) => JSON.parse(String(text)) as Record<string, unknown>,
      );
      expect(records.map((record) => record.author)).toEqual(both);
      expect(records.map((record) => record.prompt)).toEqual([TYPED, TYPED]);
    }
    expect(
      authors('SELECT data FROM events ORDER BY id').map(
        (text) => (JSON.parse(String(text)) as { data: { author: string } }).data.author,
      ),
    ).toEqual(both);
    upgraded.close();
  });
});
