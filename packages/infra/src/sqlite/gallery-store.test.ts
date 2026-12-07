import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteGalleryStore } from './gallery-store.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-17T12:00:00.000Z') };
const AT = '2026-10-17T12:00:00.000Z';
const HASH = (digit: string): string => digit.repeat(64);
const TRASH = 'E:\\Gallery\\_trash';

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-gallery-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  const projects = makeSqliteProjects(database.db);
  const threads = makeSqliteThreads(database.db);
  for (const [id, slug, root] of [
    ['prj_aaaaaaaaaa', 'fern', 'E:\\Gallery\\fern'],
    ['prj_bbbbbbbbbb', 'side', 'E:\\Gallery\\side'],
    ['prj_cccccccccc', 'away', 'D:\\away'],
  ] as const) {
    projects.insert({
      id,
      slug,
      name: slug,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(root),
      createdAt: AT,
    });
    threads.insert({ id: `thr_${id.slice(4)}`, projectId: id, slug: 'main', createdAt: AT });
  }
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const frame = (n: number, project: string, root: string, folder = ''): Frame => {
  const base = `main_stub_s${String(n)}`;
  return {
    origin: 'generated',
    id: `frm_000000000${String(n)}`,
    key: HASH(String(n)),
    imageSha256: HASH('c'),
    projectId: `prj_${project}`,
    threadId: `thr_${project}`,
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    author: 'user',
    model: 'stub',
    adapterVersion: '1.0.0+stub',
    engineVersion: 'stub 1',
    mode: 'pattern',
    profile: 'standard',
    prompt: 'coat',
    promptResolved: 'coat',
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
      image: pathPairFromWindows(`${root}\\${folder}main\\${base}.png`),
      sidecar: pathPairFromWindows(`${root}\\${folder}main\\${base}.json`),
    },
    status: folder === '' ? 'active' : 'trashed',
    ...(n === 1 ? { vote: 'like' as const } : {}),
    comment: null,
  };
};

const seedFrames = (): { moved: Frame[]; kept: Frame } => {
  const frames = makeSqliteFrames(database.db);
  const moved = [
    frame(1, 'aaaaaaaaaa', 'E:\\Gallery\\fern'),
    frame(2, 'aaaaaaaaaa', 'E:\\Gallery\\fern', '_trash\\'),
    frame(3, 'bbbbbbbbbb', 'E:\\Gallery\\side'),
  ];
  const kept = frame(4, 'cccccccccc', 'D:\\away');
  for (const one of [...moved, kept]) {
    frames.insert(one);
  }
  makeSqliteAssets(database.db).insert({
    id: 'ast_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    sha256: HASH('d'),
    name: 'coat.png',
    format: 'png',
    width: 10,
    height: 10,
    path: pathPairFromWindows(`E:\\Gallery\\fern\\_refs\\${HASH('d')}.png`),
    createdAt: AT,
  });
  return { moved, kept };
};

const rows = () => ({
  projects: database.db.prepare('SELECT id, output_root FROM projects ORDER BY id').all(),
  frames: database.db.prepare('SELECT id, data FROM frames ORDER BY id').all(),
  assets: database.db.prepare('SELECT id, path FROM assets ORDER BY id').all(),
});

describe('makeSqliteGalleryStore', () => {
  it('moves the roots, the frames (trashed too) and the assets of the named projects', () => {
    const { moved, kept } = seedFrames();
    const store = makeSqliteGalleryStore(database.db);

    const result = store.relocate({
      from: 'E:\\Gallery',
      to: 'F:\\New',
      projectIds: ['prj_aaaaaaaaaa', 'prj_bbbbbbbbbb'],
      trash: TRASH,
    });

    expect(result).toEqual({ projects: 2, frames: 3, assets: 1 });
    expect(database.db.prepare('SELECT output_root FROM projects ORDER BY id').all()).toEqual([
      { output_root: 'F:\\New\\fern' },
      { output_root: 'F:\\New\\side' },
      { output_root: 'D:\\away' },
    ]);
    const frames = makeSqliteFrames(database.db);
    expect(frames.findById(moved[0]?.id ?? 'frm_0000000001')?.files.image).toEqual({
      win: 'F:\\New\\fern\\main\\main_stub_s1.png',
      wsl: '/mnt/f/New/fern/main/main_stub_s1.png',
    });
    expect(frames.findById('frm_0000000002')).toMatchObject({
      status: 'trashed',
      files: { image: { win: 'F:\\New\\fern\\_trash\\main\\main_stub_s2.png' } },
    });
    expect(frames.findById('frm_0000000001')).toMatchObject({ vote: 'like', prompt: 'coat' });
    expect(frames.findById(kept.id)).toEqual(kept);
    expect(makeSqliteAssets(database.db).findById('ast_aaaaaaaaaa')?.path.win).toBe(
      `F:\\New\\fern\\_refs\\${HASH('d')}.png`,
    );
  });

  it("moves a workspace's own storage place that lies in the gallery with it, and leaves one elsewhere", () => {
    const workspaces = makeSqliteWorkspaces(database.db);
    workspaces.setStorage(MAIN_WORKSPACE_ID, pathPairFromWindows('E:\\Gallery\\work'));
    workspaces.insert({
      id: 'wsp_bbbbbbbbbb',
      name: 'Fern',
      kind: 'normal',
      position: -1,
      createdAt: AT,
      icon: null,
      color: null,
      folder: 'fern',
      storageRoot: pathPairFromWindows('D:\\Fern'),
    });

    makeSqliteGalleryStore(database.db).relocate({
      from: 'E:\\Gallery',
      to: 'F:\\New',
      projectIds: ['prj_aaaaaaaaaa'],
      trash: TRASH,
    });

    expect(workspaces.list().map((one) => one.storageRoot?.win)).toEqual([
      'F:\\New\\work',
      'D:\\Fern',
    ]);
  });

  it("moves a workspace's own storage place with every other stored path", () => {
    const workspaces = makeSqliteWorkspaces(database.db);
    workspaces.setStorage(MAIN_WORKSPACE_ID, pathPairFromWindows('E:\\Data\\projects\\work'));

    makeSqliteGalleryStore(database.db).rebaseAll((path) =>
      path.startsWith('E:\\Data\\') ? path.replace('E:\\Data\\', 'F:\\Moved\\') : undefined,
    );

    expect(workspaces.findById(MAIN_WORKSPACE_ID)?.storageRoot?.win).toBe(
      'F:\\Moved\\projects\\work',
    );
  });

  it('names the files of a project’s frames that still have files, as the rows say', () => {
    seedFrames();
    database.db.prepare("UPDATE frames SET status = 'purged' WHERE id = 'frm_0000000002'").run();
    const store = makeSqliteGalleryStore(database.db);

    expect(store.framePaths('prj_aaaaaaaaaa')).toEqual([
      {
        image: 'E:\\Gallery\\fern\\main\\main_stub_s1.png',
        sidecar: 'E:\\Gallery\\fern\\main\\main_stub_s1.json',
      },
    ]);
    expect(store.framePaths('prj_bbbbbbbbbb')).toHaveLength(1);
  });

  it('names the paths under a folder that rows still name, of every frame whatever its state', () => {
    seedFrames();
    database.db.prepare("UPDATE frames SET status = 'purged' WHERE id = 'frm_0000000002'").run();
    const store = makeSqliteGalleryStore(database.db);

    const named = store.namedPaths('E:\\Gallery\\fern');
    expect(named).toContain('E:\\Gallery\\fern\\main\\main_stub_s1.png');
    expect(named).toContain('E:\\Gallery\\fern\\main\\main_stub_s1.json');
    expect(named.every((path) => path.startsWith('E:\\Gallery\\fern\\'))).toBe(true);
    expect(store.namedPaths('F:\\Nothing')).toEqual([]);
  });

  it('names the assets and both places of an unfinished file move, whatever the case of the folder asked', () => {
    seedFrames();
    const frames = makeSqliteFrames(database.db);
    const moving = frame(9, 'cccccccccc', 'D:\\away', '_trash\\');
    frames.insert(moving);
    frames.markMove(moving.id, {
      from: { image: `${TRASH}\\a.png`, sidecar: `${TRASH}\\a.json` },
      to: { image: 'E:\\Gallery\\fern\\b.png', sidecar: 'E:\\Gallery\\fern\\b.json' },
    });
    const store = makeSqliteGalleryStore(database.db);

    const named = store.namedPaths('e:\\gallery').map((path) => path.toLowerCase());
    for (const path of [
      `E:\\Gallery\\fern\\_refs\\${HASH('d')}.png`,
      `${TRASH}\\a.png`,
      `${TRASH}\\a.json`,
      'E:\\Gallery\\fern\\b.png',
      'E:\\Gallery\\fern\\b.json',
      'E:\\Gallery\\side\\main\\main_stub_s3.png',
    ]) {
      expect(named).toContain(path.toLowerCase());
    }
    expect(named.some((path) => path.startsWith('d:\\away'))).toBe(false);
  });

  it('changes nothing when one row cannot be rewritten', () => {
    seedFrames();
    database.db.prepare("UPDATE frames SET data = 'not json' WHERE id = 'frm_0000000003'").run();
    const before = rows();

    expect(() =>
      makeSqliteGalleryStore(database.db).relocate({
        from: 'E:\\Gallery',
        to: 'F:\\New',
        projectIds: ['prj_aaaaaaaaaa', 'prj_bbbbbbbbbb'],
        trash: TRASH,
      }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL' }) as Error);

    expect(rows()).toEqual(before);
  });

  it('refuses an unknown project and a project outside the gallery, changing nothing', () => {
    seedFrames();
    const before = rows();
    const store = makeSqliteGalleryStore(database.db);
    expect(() =>
      store.relocate({
        from: 'E:\\Gallery',
        to: 'F:\\New',
        projectIds: ['prj_zzzzzzzzzz'],
        trash: TRASH,
      }),
    ).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
    expect(() =>
      store.relocate({
        from: 'E:\\Gallery',
        to: 'F:\\New',
        projectIds: ['prj_aaaaaaaaaa', 'prj_cccccccccc'],
        trash: TRASH,
      }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL' }) as Error);
    expect(rows()).toEqual(before);
  });

  it('moves every frame in the shared trash, a tombstone’s and one of a project outside the gallery too', () => {
    const frames = makeSqliteFrames(database.db);
    const inShared = (n: number, project: string): Frame => ({
      ...frame(n, project, TRASH, 't\\'),
      files: {
        image: pathPairFromWindows(`${TRASH}\\n${String(n)}.png`),
        sidecar: pathPairFromWindows(`${TRASH}\\n${String(n)}.json`),
      },
    });
    const ownTrash = frame(7, 'cccccccccc', 'D:\\away', '_trash\\');
    for (const one of [inShared(5, 'bbbbbbbbbb'), inShared(6, 'cccccccccc'), ownTrash]) {
      frames.insert(one);
    }
    makeSqliteProjects(database.db).bury('prj_bbbbbbbbbb', AT);

    const result = makeSqliteGalleryStore(database.db).relocate({
      from: 'E:\\Gallery',
      to: 'F:\\New',
      projectIds: ['prj_aaaaaaaaaa'],
      trash: TRASH,
    });

    expect(result.frames).toBe(2);
    for (const n of [5, 6]) {
      expect(frames.findById(`frm_000000000${String(n)}`)?.files).toMatchObject({
        image: { win: `F:\\New\\_trash\\n${String(n)}.png` },
        sidecar: { win: `F:\\New\\_trash\\n${String(n)}.json` },
      });
    }
    expect(frames.findById(ownTrash.id)).toEqual(ownTrash);
  });

  it('moves a recorded move into the shared trash with the gallery, also for a frame still in its own trash', () => {
    const frames = makeSqliteFrames(database.db);
    const waiting = frame(8, 'cccccccccc', 'D:\\away', '_trash\\');
    frames.insert(waiting);
    frames.markMove(waiting.id, {
      to: { image: `${TRASH}\\w.png`, sidecar: `${TRASH}\\w.json` },
    });

    const result = makeSqliteGalleryStore(database.db).relocate({
      from: 'E:\\Gallery',
      to: 'F:\\New',
      projectIds: ['prj_aaaaaaaaaa'],
      trash: TRASH,
    });

    expect(result.frames).toBe(1);
    expect(frames.listMoves()).toEqual([
      {
        frame: waiting,
        to: { image: 'F:\\New\\_trash\\w.png', sidecar: 'F:\\New\\_trash\\w.json' },
      },
    ]);
  });

  it('moves the places a recorded move comes from with the gallery too', () => {
    const frames = makeSqliteFrames(database.db);
    const moving = frame(9, 'cccccccccc', 'D:\\away', '_trash\\');
    frames.insert(moving);
    // a restore on its way out of the shared trash
    frames.markMove(moving.id, {
      from: { image: `${TRASH}\\a.png`, sidecar: `${TRASH}\\a.json` },
      to: { image: 'D:\\away\\a.png', sidecar: 'D:\\away\\a.json' },
    });

    makeSqliteGalleryStore(database.db).relocate({
      from: 'E:\\Gallery',
      to: 'F:\\New',
      projectIds: ['prj_aaaaaaaaaa'],
      trash: TRASH,
    });

    expect(frames.pendingMove(moving.id)).toEqual({
      from: { image: 'F:\\New\\_trash\\a.png', sidecar: 'F:\\New\\_trash\\a.json' },
      to: { image: 'D:\\away\\a.png', sidecar: 'D:\\away\\a.json' },
    });
  });
});
