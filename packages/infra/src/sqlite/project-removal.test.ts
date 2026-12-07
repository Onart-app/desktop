/**
 * What a project's deletion needs from SQLite: the asset reads by project and by path, and
 * `ProjectRepository.remove` deleting every row of a project, and only its own, in one transaction.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteJobs } from './job-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Asset, Frame, GeneratedFrame, ProjectId, ResolvedJob } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-project-removal-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows('E:\\out'),
    createdAt: AT,
  });
  makeSqliteThreads(database.db).insert({
    id: 'thr_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    slug: 'red-scarf',
    createdAt: AT,
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const HASH = (digit: string): string => digit.repeat(64);

const frame = (n: number, over: Partial<GeneratedFrame> = {}): Frame => {
  const base = `red-scarf_stub_s${String(n)}`;
  return {
    origin: 'generated',
    id: `frm_000000000${String(n)}`,
    key: HASH(String(n)),
    imageSha256: HASH('c'),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    author: 'user',
    model: 'stub',
    adapterVersion: '1.0.0+stub',
    engineVersion: 'stub 1',
    mode: 'pattern',
    profile: 'standard',
    prompt: 'шуба',
    promptResolved: 'шуба',
    negative: '',
    seed: n,
    width: 512,
    height: 512,
    steps: 6,
    cfg: 3,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: [],
    timings: { queueMs: 1, runMs: 2 },
    createdAt: AT,
    files: {
      image: pathPairFromWindows(`E:\\out\\red-scarf\\${base}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\red-scarf\\${base}.json`),
    },
    status: 'active',
    comment: null,
    ...over,
  };
};

describe('makeSqliteAssets by project and by path', () => {
  const asset = (id: string, projectId: ProjectId, digit: string, path: string): Asset => ({
    id: `ast_${id.repeat(10)}`,
    projectId,
    sha256: HASH(digit),
    name: 'coat.png',
    format: 'png',
    width: 100,
    height: 50,
    path: pathPairFromWindows(path),
    createdAt: AT,
  });

  it("lists one project's assets oldest first and finds every asset naming a path, any letter case", () => {
    makeSqliteProjects(database.db).insert({
      id: 'prj_bbbbbbbbbb',
      slug: 'other',
      name: 'other',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows('E:\\out'),
      createdAt: AT,
    });
    const assets = makeSqliteAssets(database.db);
    const first = asset('a', 'prj_aaaaaaaaaa', 'd', `E:\\out\\_refs\\${HASH('d')}.png`);
    const second = asset('b', 'prj_aaaaaaaaaa', 'e', `E:\\out\\_refs\\${HASH('e')}.png`);
    const shared = asset('c', 'prj_bbbbbbbbbb', 'd', `E:\\OUT\\_refs\\${HASH('d')}.png`);
    assets.insert(first);
    assets.insert(second);
    assets.insert(shared);

    expect(assets.listByProject('prj_aaaaaaaaaa')).toEqual([first, second]);
    expect(assets.listByProject('prj_bbbbbbbbbb')).toEqual([shared]);
    expect(assets.listByProject('prj_zzzzzzzzzz')).toEqual([]);
    expect(assets.findByPath(first.path.win).map((found) => found.id)).toEqual([
      first.id,
      shared.id,
    ]);
    expect(assets.findByPath('E:\\out\\_refs\\nothing.png')).toEqual([]);
  });

  it('folds the letters of every script, not only ASCII: a Cyrillic folder in another case is the same path', () => {
    makeSqliteProjects(database.db).insert({
      id: 'prj_bbbbbbbbbb',
      slug: 'other',
      name: 'other',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows('E:\\Банер'),
      createdAt: AT,
    });
    const assets = makeSqliteAssets(database.db);
    const mine = asset('a', 'prj_aaaaaaaaaa', 'd', `E:\\Банер\\_refs\\${HASH('d')}.png`);
    const theirs = asset('b', 'prj_bbbbbbbbbb', 'd', `E:\\БАНЕР\\_refs\\${HASH('d')}.PNG`);
    const stranger = asset('c', 'prj_bbbbbbbbbb', 'e', `E:\\Постер\\_refs\\${HASH('e')}.png`);
    for (const one of [mine, theirs, stranger]) {
      assets.insert(one);
    }

    // the folder names are Ukrainian data: the path match must fold letters SQLite's own `lower()` does not know
    const lowered = `e:\\банер\\_refs\\${HASH('d')}.png`;
    expect(assets.findByPath(lowered).map((one) => one.id)).toEqual([mine.id, theirs.id]);
    expect(assets.findByPath(stranger.path.win).map((one) => one.id)).toEqual([stranger.id]);
  });
});

describe('makeSqliteProjects remove', () => {
  const OTHER = 'prj_bbbbbbbbbb';
  const count = (table: string, projectColumn = 'project_id'): Record<string, number> => {
    const rows = database.db
      .prepare(
        `SELECT ${projectColumn} AS project, COUNT(*) AS n FROM ${table} GROUP BY ${projectColumn}`,
      )
      .all() as { project: string; n: number }[];
    return Object.fromEntries(rows.map((row) => [row.project, row.n]));
  };

  /** Both projects get a thread, a turn, a frame, a job, an asset and a pick; the other project's ids differ in one letter. */
  const seed = () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert({
      id: OTHER,
      slug: 'other',
      name: 'other',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows('E:\\other'),
      createdAt: AT,
    });
    const threads = makeSqliteThreads(database.db);
    threads.insert({ id: 'thr_bbbbbbbbbb', projectId: OTHER, slug: 'main', createdAt: AT });
    const turns = makeSqliteTurns(database.db);
    turns.insert({
      kind: 'note',
      id: 'trn_aaaaaaaaaa',
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      message: 'a',
      createdAt: AT,
    });
    turns.insert({
      kind: 'note',
      id: 'trn_bbbbbbbbbb',
      projectId: OTHER,
      threadId: 'thr_bbbbbbbbbb',
      author: 'user',
      message: 'b',
      createdAt: AT,
    });
    const frames = makeSqliteFrames(database.db);
    frames.insert(frame(1));
    frames.insert(
      frame(2, {
        id: 'frm_0000000099',
        projectId: OTHER,
        threadId: 'thr_bbbbbbbbbb',
        turnId: 'trn_bbbbbbbbbb',
        files: {
          image: pathPairFromWindows('E:\\other\\b.png'),
          sidecar: pathPairFromWindows('E:\\other\\b.json'),
        },
      }),
    );
    const jobs = makeSqliteJobs(database.db);
    const resolved = { jobId: 'job_x' } as unknown as ResolvedJob;
    for (const [n, projectId, threadId, turnId] of [
      [1, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa'],
      [2, OTHER, 'thr_bbbbbbbbbb', 'trn_bbbbbbbbbb'],
    ] as const) {
      jobs.insert({
        job: {
          id: `job_${String(n).repeat(10)}`,
          turnId,
          projectId,
          threadId,
          author: 'user',
          model: 'stub',
          mode: 'pattern',
          seed: n,
          state: 'done',
          priority: 10,
          attempts: 1,
          createdAt: AT,
        },
        resolved,
        key: HASH(String(n)),
        warnings: [],
      });
    }
    const assets = makeSqliteAssets(database.db);
    for (const [id, projectId] of [
      ['a', 'prj_aaaaaaaaaa'],
      ['b', OTHER],
    ] as const) {
      assets.insert({
        id: `ast_${id.repeat(10)}`,
        projectId,
        sha256: HASH('d'),
        name: 'x.png',
        format: 'png',
        width: 1,
        height: 1,
        path: pathPairFromWindows(`E:\\${id}\\_refs\\${HASH('d')}.png`),
        createdAt: AT,
      });
    }
    const journal = makeSqlitePickJournal(database.db);
    for (const [frameId, threadId] of [
      ['frm_0000000001', 'thr_aaaaaaaaaa'],
      ['frm_0000000099', 'thr_bbbbbbbbbb'],
    ] as const) {
      journal.append({ frameId, threadId, action: 'like', author: 'user', at: AT });
    }
    return projects;
  };

  it("deletes the project's rows in all seven tables and none of another project's", () => {
    const projects = seed();
    const A = 'prj_aaaaaaaaaa';
    expect([
      count('threads'),
      count('turns'),
      count('frames'),
      count('jobs'),
      count('assets'),
    ]).toEqual(Array.from({ length: 5 }, () => ({ [A]: 1, [OTHER]: 1 })));

    projects.close(A);
    projects.remove(A);

    expect(count('projects', 'id')).toEqual({ [OTHER]: 1 });
    for (const table of ['threads', 'turns', 'frames', 'jobs', 'assets']) {
      expect(count(table)).toEqual({ [OTHER]: 1 });
    }
    expect(database.db.prepare('SELECT thread_id FROM pick_journal').all()).toEqual([
      { thread_id: 'thr_bbbbbbbbbb' },
    ]);
  });

  it('buries a project with trashed frames: they, their turns and journal stay, the rest goes, and the row hides', () => {
    const projects = seed();
    const A = 'prj_aaaaaaaaaa';
    makeSqliteTurns(database.db).insert({
      kind: 'note',
      id: 'trn_aaaaaaaaac',
      projectId: A,
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      message: 'c',
      createdAt: AT,
    });
    const frames = makeSqliteFrames(database.db);
    const kept = frame(3, { status: 'trashed', turnId: 'trn_aaaaaaaaac' });
    frames.insert(kept);
    frames.insert(frame(4, { status: 'purged' }));
    makeSqlitePickJournal(database.db).append({
      frameId: kept.id,
      threadId: 'thr_aaaaaaaaaa',
      action: 'trash',
      author: 'user',
      at: AT,
    });

    projects.close(A);
    projects.bury(A, '2026-10-29T00:00:00.000Z');

    expect(count('frames')).toEqual({ [A]: 1, [OTHER]: 1 });
    expect(count('turns')).toEqual({ [A]: 1, [OTHER]: 1 });
    expect(count('threads')).toEqual({ [A]: 1, [OTHER]: 1 });
    expect(count('jobs')).toEqual({ [OTHER]: 1 });
    expect(count('assets')).toEqual({ [OTHER]: 1 });
    expect(database.db.prepare('SELECT frame_id FROM pick_journal ORDER BY seq').all()).toEqual([
      { frame_id: 'frm_0000000099' },
      { frame_id: kept.id },
    ]);
    expect(database.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(projects.findById(A)).toBeUndefined();
    expect(projects.findBySlug('fern')).toBeUndefined();
    expect(projects.list().map((one) => one.id)).toEqual([OTHER]);
    expect(projects.findTombstone(A)).toMatchObject({ name: 'fern', slug: `~deleted-${A}` });
    expect(projects.listTombstones()).toMatchObject([{ project: { id: A }, trashed: 1 }]);
    const read = frames.findById(kept.id);
    expect(read).toMatchObject({ projectDeleted: true, projectName: 'fern' });

    frames.update({ ...(read ?? kept), vote: 'like' });
    const { data } = database.db.prepare('SELECT data FROM frames WHERE id = ?').get(kept.id) as {
      data: string;
    };
    expect(data).not.toContain('projectDeleted');

    projects.remove(A);
    expect(count('projects', 'id')).toEqual({ [OTHER]: 1 });
    expect(count('frames')).toEqual({ [OTHER]: 1 });
  });

  it('holds no place of the user’s own order for a tombstone, and refuses to pin or move one', () => {
    const projects = makeSqliteProjects(database.db);
    const A = 'prj_aaaaaaaaaa';
    expect([...projects.positions()]).toEqual([[A, 1]]);

    projects.bury(A, AT);
    expect([...projects.positions()]).toEqual([]);
    projects.insert({
      id: 'prj_cccccccccc',
      slug: 'next',
      name: 'next',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows('E:\\out2'),
      createdAt: AT,
    });
    // the first place is one above the live projects only: the tombstone's place 1 does not count
    expect([...projects.positions()]).toEqual([['prj_cccccccccc', 1]]);
    expect(() => {
      projects.pin(A, AT);
    }).toThrow(/not found|No project/i);
    expect(() => {
      projects.setWorkspace(A, MAIN_WORKSPACE_ID);
    }).toThrow(/not found|No project/i);
  });

  it('keeps the record of an unfinished move into the shared trash until the row is rewritten', () => {
    seed();
    const frames = makeSqliteFrames(database.db);
    const to = { image: 'E:\\gallery\\_trash\\a.png', sidecar: 'E:\\gallery\\_trash\\a.json' };

    frames.markMove('frm_0000000001', { to });

    expect(frames.listMoves()).toEqual([{ frame: frames.findById('frm_0000000001'), to }]);
    const current = frames.findById('frm_0000000001');
    expect(current).not.toHaveProperty('moving');
    frames.update({ ...frame(1), status: 'trashed' });
    expect(frames.listMoves()).toEqual([]);
    expect(() => {
      frames.markMove('frm_0000000077', undefined);
    }).toThrow(/No frame/);
  });

  it('deletes a project whose frame came from another project: the job there forgets it, its picks go', () => {
    const projects = seed();
    const A = 'prj_aaaaaaaaaa';
    // frm_0000000001 was made by the other project's job and moved into A: that job and a pick there still name it
    database.db
      .prepare("UPDATE jobs SET frame_id = 'frm_0000000001' WHERE project_id = ?")
      .run(OTHER);
    makeSqlitePickJournal(database.db).append({
      frameId: 'frm_0000000001',
      threadId: 'thr_bbbbbbbbbb',
      action: 'comment',
      author: 'user',
      at: AT,
      comment: 'ok',
    });

    projects.close(A);
    projects.remove(A);

    expect(count('projects', 'id')).toEqual({ [OTHER]: 1 });
    expect(database.db.prepare('SELECT id, frame_id FROM jobs').all()).toEqual([
      { id: 'job_2222222222', frame_id: null },
    ]);
    expect(database.db.prepare('SELECT frame_id FROM pick_journal').all()).toEqual([
      { frame_id: 'frm_0000000099' },
    ]);
  });

  it('changes nothing when a row cannot be deleted, and leaves the project closed', () => {
    const projects = seed();
    database.db.exec(
      "CREATE TRIGGER stop BEFORE DELETE ON assets BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    projects.close('prj_aaaaaaaaaa');

    expect(() => {
      projects.remove('prj_aaaaaaaaaa');
    }).toThrow(expect.objectContaining({ code: 'INTERNAL' }) as Error);

    expect(count('frames')).toEqual({ prj_aaaaaaaaaa: 1, [OTHER]: 1 });
    expect(count('jobs')).toEqual({ prj_aaaaaaaaaa: 1, [OTHER]: 1 });
    expect(projects.findById('prj_aaaaaaaaaa')).toBeUndefined();
  });
});
