import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-29T12:00:00.000Z') };
const AT = '2026-10-29T12:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-favorites-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `frame-favorites` (017), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '017') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

/** A valid imported frame's stored JSON (without its index fields). */
const sidecarBody = (): Record<string, unknown> => ({
  origin: 'imported',
  id: 'frm_aaaaaaaaaa',
  key: 'a'.repeat(64),
  imageSha256: 'c'.repeat(64),
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  turnId: 'trn_aaaaaaaaaa',
  author: 'user',
  mode: 'import',
  width: 64,
  height: 64,
  transparent: false,
  parentId: null,
  warnings: [],
  createdAt: AT,
  upload: { name: 'a.png', format: 'png', bytes: 10 },
  files: {
    image: pathPairFromWindows(String.raw`E:\out\a.png`),
    sidecar: pathPairFromWindows(String.raw`E:\out\a.json`),
  },
});

describe('migration 017-frame-favorites', () => {
  it('adds the column off for the frames that exist, and refuses a value but 0 and 1', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    older.db.exec(
      `INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id)
       VALUES ('prj_aaaaaaaaaa', 'fern', 'fern', 'E:\\out', '${AT}', '${MAIN_WORKSPACE_ID}')`,
    );
    older.db.exec(
      `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'main', '${AT}')`,
    );
    older.db.exec(
      `INSERT INTO turns (id, project_id, thread_id, author, kind, job_ids, created_at)
       VALUES ('trn_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'lead', 'generate', '[]', '${AT}')`,
    );
    older.db.exec(
      `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
       VALUES ('frm_aaaaaaaaaa', 'k', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'job_aaaaaaaaaa', 'active', 'a', '{}', '${AT}')`,
    );
    older.close();

    const upgraded = openStudioDatabase({ file, clock });
    expect(upgraded.applied).toEqual(shippedFrom('017-frame-favorites'));
    expect(upgraded.db.prepare('SELECT favorite FROM frames').all()).toEqual([{ favorite: 0 }]);
    expect(() => {
      upgraded.db.exec("UPDATE frames SET favorite = 2 WHERE id = 'frm_aaaaaaaaaa'");
    }).toThrow();

    // the repository reads and writes it, and a list filters by it
    upgraded.db.prepare('UPDATE frames SET data = ?').run(JSON.stringify(sidecarBody()));
    const frames = makeSqliteFrames(upgraded.db);
    const frame = frames.findById('frm_aaaaaaaaaa');
    expect(frame).not.toHaveProperty('favorite');
    if (frame === undefined) {
      throw new Error('the frame is gone');
    }
    frames.update({ ...frame, favorite: true });
    expect(frames.findById(frame.id)).toMatchObject({ favorite: true });
    expect(frames.list({ favorite: true }).items.map((item) => item.id)).toEqual([frame.id]);
    expect(frames.list({ favorite: false }).items).toEqual([]);
    upgraded.close();
  });
});
