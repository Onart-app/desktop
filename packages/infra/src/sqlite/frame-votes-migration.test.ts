import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';

import type { Clock } from '@onart/core';
import type { FrameId } from '@onart/contracts';

const clock: Clock = { now: () => new Date('2026-10-28T09:00:00.000Z') };
const AT = '2026-10-28T09:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-votes-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const idOf = (n: number): FrameId => `frm_000000000${String(n)}`;

/** A frame's stored JSON (without its status, star and comment, which are columns). */
const bodyOf = (n: number): string =>
  JSON.stringify({
    origin: 'imported',
    id: idOf(n),
    key: String(n).repeat(64),
    imageSha256: String(n).repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    author: 'lead',
    mode: 'import',
    width: 64,
    height: 64,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: AT,
    upload: { name: `f${String(n)}.png`, format: 'png', bytes: 10 },
    files: {
      image: pathPairFromWindows(`E:\\out\\f${String(n)}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\f${String(n)}.json`),
    },
  });

/** A database at migration 014: three frames (two starred, one of them trashed) and a journal with a gap in `seq`. */
const databaseAt014 = (file: string): void => {
  const old = join(dir, 'old-migrations');
  mkdirSync(old);
  for (const name of readdirSync(STUDIO_MIGRATIONS_DIR).filter((one) => one < '015')) {
    copyFileSync(join(STUDIO_MIGRATIONS_DIR, name), join(old, name));
  }
  const database = openStudioDatabase({ file, clock, migrationsDir: old });
  const { db } = database;
  db.prepare(
    'INSERT INTO projects (id, slug, name, output_root, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run('prj_aaaaaaaaaa', 'pa', 'a', '{"win":"E:\\\\out","wsl":"/mnt/e/out"}', AT);
  db.prepare('INSERT INTO threads (id, project_id, slug, created_at) VALUES (?, ?, ?, ?)').run(
    'thr_aaaaaaaaaa',
    'prj_aaaaaaaaaa',
    'main',
    AT,
  );
  const rows = [
    [1, 'active', 1],
    [2, 'active', 0],
    [3, 'trashed', 1],
  ] as const;
  for (const [n, status, starred] of rows) {
    db.prepare(
      `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, starred, base_name, data, created_at)
       VALUES (?, ?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', '', ?, ?, ?, ?, ?)`,
    ).run(idOf(n), String(n).repeat(64), status, starred, `f${String(n)}`, bodyOf(n), AT);
  }
  const insert = db.prepare(
    "INSERT INTO pick_journal (seq, frame_id, thread_id, action, author, at, comment) VALUES (?, ?, 'thr_aaaaaaaaaa', ?, ?, ?, ?)",
  );
  insert.run(1, idOf(1), 'star', 'lead', AT, null);
  insert.run(2, idOf(2), 'star', 'agent:claude', AT, null);
  insert.run(3, idOf(2), 'unstar', 'lead', AT, null);
  insert.run(4, idOf(3), 'trash', 'lead', AT, null);
  insert.run(9, idOf(1), 'comment', 'lead', AT, 'warmer');
  // a deleted project took the newest entry along: the counter (12) is past the largest row left (9)
  insert.run(12, idOf(1), 'trash', 'lead', AT, null);
  db.prepare('DELETE FROM pick_journal WHERE seq = 12').run();
  database.close();
};

describe('migration 015: the star becomes a vote', () => {
  it('turns starred frames into liked ones and old star / unstar entries into like / clear', () => {
    const file = join(dir, 'studio.db');
    databaseAt014(file);

    const database = openStudioDatabase({ file, clock });
    expect(database.applied).toEqual(shippedFrom('015-frame-votes'));

    const frames = makeSqliteFrames(database.db);
    expect(frames.findById(idOf(1))).toMatchObject({ status: 'active', vote: 'like' });
    expect(frames.findById(idOf(2))).not.toHaveProperty('vote');
    expect(frames.findById(idOf(3))).toMatchObject({ status: 'trashed', vote: 'like' });
    expect(frames.list({ vote: 'like' }).items.map((item) => item.id)).toEqual([idOf(3), idOf(1)]);

    const journal = makeSqlitePickJournal(database.db);
    expect(journal.list().map((e) => [e.seq, e.frameId, e.action, e.author, e.comment])).toEqual([
      [1, idOf(1), 'like', 'user', undefined],
      [2, idOf(2), 'like', 'agent:claude', undefined],
      [3, idOf(2), 'clear', 'user', undefined],
      [4, idOf(3), 'trash', 'user', undefined],
      [9, idOf(1), 'comment', 'user', 'warmer'],
    ]);
    const next = journal.append({
      frameId: idOf(2),
      threadId: 'thr_aaaaaaaaaa',
      action: 'dislike',
      author: 'user',
      at: AT,
    });
    expect(next.seq).toBe(13);
    expect(() =>
      database.db
        .prepare(
          "INSERT INTO pick_journal (frame_id, thread_id, action, author, at) VALUES (?, 'thr_aaaaaaaaaa', 'star', 'lead', ?)",
        )
        .run(idOf(1), AT),
    ).toThrow();
    database.close();
  });
});
