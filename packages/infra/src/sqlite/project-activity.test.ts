import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjectActivity } from './project-activity.ts';
import { makeSqliteProjects } from './project-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';
import type { Project } from '@onart/contracts';

const clock: Clock = { now: () => new Date('2026-10-19T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-activity-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  database.db.exec('PRAGMA foreign_keys = OFF');
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const project = (id: string, slug: string): Project => ({
  id: `prj_${id}`,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: `E:\\${slug}`, wsl: `/mnt/e/${slug}` },
  createdAt: '2026-10-01T00:00:00.000Z',
});

const addTurn = (projectId: string, n: number, at: string): void => {
  database.db
    .prepare(
      "INSERT INTO turns (id, project_id, thread_id, author, kind, job_ids, created_at) VALUES (?, ?, 'thr', 'agent:x', 'note', '[]', ?)",
    )
    .run(`trn_${String(n).padStart(10, '0')}`, projectId, at);
};

const addFrame = (
  projectId: string,
  n: number,
  status: string,
  vote: 'like' | 'dislike' | null = null,
): void => {
  database.db
    .prepare(
      "INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, vote, base_name, data, created_at) VALUES (?, 'k', ?, 'thr', 'trn', 'job', ?, ?, ?, '{}', '2026-10-02T00:00:00.000Z')",
    )
    .run(`frm_${String(n).padStart(10, '0')}`, projectId, status, vote, `f${String(n)}`);
};

describe('makeSqliteProjectActivity', () => {
  it('answers the newest turn per project and counts every active frame, the disliked too', () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert(project('aaaaaaaaaa', 'a'));
    projects.insert(project('bbbbbbbbbb', 'b'));
    projects.insert(project('cccccccccc', 'c'));
    addTurn('prj_aaaaaaaaaa', 1, '2026-10-05T00:00:00.000Z');
    addTurn('prj_aaaaaaaaaa', 2, '2026-10-09T00:00:00.000Z');
    addTurn('prj_bbbbbbbbbb', 3, '2026-10-07T00:00:00.000Z');
    addFrame('prj_aaaaaaaaaa', 1, 'active');
    addFrame('prj_aaaaaaaaaa', 2, 'active', 'like');
    addFrame('prj_aaaaaaaaaa', 6, 'active', 'dislike');
    addFrame('prj_aaaaaaaaaa', 3, 'trashed');
    addFrame('prj_aaaaaaaaaa', 4, 'purged');
    addFrame('prj_cccccccccc', 5, 'active');

    const seen = makeSqliteProjectActivity(database.db).read();

    expect(seen.get('prj_aaaaaaaaaa')).toEqual({ activeAt: '2026-10-09T00:00:00.000Z', frames: 3 });
    expect(seen.get('prj_bbbbbbbbbb')).toEqual({ activeAt: '2026-10-07T00:00:00.000Z', frames: 0 });
    expect(seen.get('prj_cccccccccc')).toEqual({ frames: 1 });
    expect(seen.has('prj_dddddddddd')).toBe(false);
    // the anonymous session's end counts every active frame, the disliked one too
    expect(makeSqliteProjectActivity(database.db).activeFrames('prj_aaaaaaaaaa')).toBe(3);
    expect(makeSqliteProjectActivity(database.db).trashedFrames('prj_aaaaaaaaaa')).toBe(1);
  });

  it('reads 10,000 frames within a 20 ms budget', () => {
    makeSqliteProjects(database.db).insert(project('aaaaaaaaaa', 'a'));
    database.db.exec('BEGIN');
    for (let n = 0; n < 10_000; n += 1) {
      addFrame('prj_aaaaaaaaaa', n, 'active');
    }
    database.db.exec('COMMIT');
    const activity = makeSqliteProjectActivity(database.db);

    // best of five reads: one slow read on a loaded machine (the full run) is noise, not a missing index
    let took = Number.POSITIVE_INFINITY;
    let seen = activity.read();
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      seen = activity.read();
      took = Math.min(took, performance.now() - started);
    }

    expect(seen.get('prj_aaaaaaaaaa')?.frames).toBe(10_000);
    // above 20 ms the list needs an index (measured: ~1 ms, so a loaded machine still has room)
    expect(took).toBeLessThan(20);
  });
});

describe('projects.pin in SQLite', () => {
  it('round-trips pinnedAt, unpins, and refuses an unknown project', () => {
    const projects = makeSqliteProjects(database.db);
    const first = project('aaaaaaaaaa', 'a');
    projects.insert(first);

    projects.pin(first.id, '2026-10-19T12:00:00.000Z');
    expect(projects.findById(first.id)).toEqual({ ...first, pinnedAt: '2026-10-19T12:00:00.000Z' });
    expect(projects.list()[0]?.pinnedAt).toBe('2026-10-19T12:00:00.000Z');

    projects.pin(first.id, null);
    expect(projects.findById(first.id)).toEqual(first);
    expect(() => {
      projects.pin('prj_zzzzzzzzzz', 'x');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });
});
