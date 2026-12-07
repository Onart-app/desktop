/** `ProjectRepository.softBury | findSoftTombstone | unbury` over a real database. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame, ProjectId } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-04T12:00:00.000Z') };
const AT = '2026-11-04T12:00:00.000Z';
const A = 'prj_aaaaaaaaaa';
const B = 'prj_bbbbbbbbbb';

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-soft-burial-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  const projects = makeSqliteProjects(database.db);
  for (const [id, slug] of [
    [A, 'fern'],
    [B, 'other'],
  ] as const) {
    projects.insert({
      id,
      slug,
      name: slug,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(`E:\\${slug}`),
      createdAt: AT,
    });
  }
  makeSqliteThreads(database.db).insert({
    id: 'thr_aaaaaaaaaa',
    projectId: A,
    slug: 'main',
    createdAt: AT,
  });
  makeSqliteAssets(database.db).insert({
    id: 'ast_aaaaaaaaaa',
    projectId: A,
    sha256: 'd'.repeat(64),
    name: 'x.png',
    format: 'png',
    width: 1,
    height: 1,
    path: pathPairFromWindows('E:\\fern\\_refs\\x.png'),
    createdAt: AT,
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const rowsOf = (table: string, id: ProjectId): number => {
  const row = database.db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id = ?`)
    .get(id) as { n: number };
  return row.n;
};

describe('softBury', () => {
  it('changes only the mark and the slug, and unbury gives the project back in its place', () => {
    const projects = makeSqliteProjects(database.db);
    const place = projects.positions().get(A);

    projects.close(A);
    projects.softBury(A, AT);

    expect([rowsOf('threads', A), rowsOf('assets', A)]).toEqual([1, 1]);
    expect(projects.findById(A)).toBeUndefined();
    expect(projects.findBySlug('fern')).toBeUndefined();
    expect(projects.findTombstone(A)).toMatchObject({ slug: `~deleted-${A}` });
    expect(projects.findSoftTombstone(A)).toMatchObject({ slug: 'fern', name: 'fern' });
    expect(projects.listTombstones()).toMatchObject([{ trashed: 0, deletedAt: AT }]);
    expect(() => {
      projects.softBury(A, AT);
    }).toThrow(/No project/);

    projects.unbury(A, 'fern');

    expect(projects.findSoftTombstone(A)).toBeUndefined();
    expect(projects.findById(A)).toMatchObject({ slug: 'fern' });
    expect(projects.positions().get(A)).toBe(place);
  });

  it('is told from a full burial, and an unbury onto a taken slug is a conflict', () => {
    const projects = makeSqliteProjects(database.db);
    projects.close(A);
    projects.bury(A, AT);

    expect(projects.findTombstone(A)).toBeDefined();
    expect(projects.findSoftTombstone(A)).toBeUndefined();
    expect(() => {
      projects.unbury(A, 'fern');
    }).toThrow(/No project/);

    projects.softBury(B, AT);
    projects.insert({
      id: 'prj_cccccccccc',
      slug: 'other',
      name: 'new',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows('E:\\new'),
      createdAt: AT,
    });
    expect(() => {
      projects.unbury(B, 'other');
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
  });
});

describe('a frame of a soft tombstone', () => {
  /** An uploaded picture lying in the trash of project A. */
  const trashed = {
    origin: 'imported',
    id: 'frm_0000000001',
    key: 'e'.repeat(64),
    imageSha256: 'e'.repeat(64),
    projectId: A,
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_0000000001',
    author: 'user',
    mode: 'import',
    width: 8,
    height: 8,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: AT,
    files: {
      image: pathPairFromWindows('E:\\fern\\a.webp'),
      sidecar: pathPairFromWindows('E:\\fern\\a.json'),
    },
    upload: { name: 'a.webp', format: 'webp', bytes: 3 },
    status: 'trashed',
    comment: null,
  } as Frame;

  it('reads `projectTrashed` once the project is soft-buried, not once it is fully buried', () => {
    const projects = makeSqliteProjects(database.db);
    const frames = makeSqliteFrames(database.db);
    frames.insert(trashed);
    expect(frames.findById(trashed.id)?.projectDeleted).toBeUndefined();

    projects.close(A);
    projects.softBury(A, AT);
    expect(frames.findById(trashed.id)).toMatchObject({
      projectDeleted: true,
      projectTrashed: true,
    });

    projects.unbury(A, 'fern');
    expect(frames.findById(trashed.id)?.projectDeleted).toBeUndefined();

    projects.close(A);
    projects.bury(A, AT);
    const buried = frames.findById(trashed.id);
    expect(buried?.projectDeleted).toBe(true);
    expect(buried?.projectTrashed).toBeUndefined();
  });
});
