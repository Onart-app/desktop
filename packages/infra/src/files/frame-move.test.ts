import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FrameSidecarSchema, MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import {
  makeEnsureThread,
  makeFrameActions,
  makeImportLock,
  makeKeepJournal,
  makeUploadAsset,
} from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { randomIds } from '../ids/random-ids.ts';
import { makeSqliteAssets } from '../sqlite/asset-repository.ts';
import { makeSqliteEventBus } from '../sqlite/sqlite-event-bus.ts';
import { makeSqliteFrames } from '../sqlite/frame-repository.ts';
import { openStudioDatabase } from '../sqlite/open-database.ts';
import { makeSqlitePickJournal } from '../sqlite/pick-journal.ts';
import { makeSqliteProjects } from '../sqlite/project-repository.ts';
import { makeSqliteStudioMeta } from '../sqlite/studio-meta.ts';
import { makeSqliteThreads } from '../sqlite/thread-repository.ts';
import { makeSqliteTurns } from '../sqlite/turn-repository.ts';
import { makeSqliteWorkspaces } from '../sqlite/workspace-repository.ts';
import { encodePng } from '../stub/png.ts';
import { makeFrameFiles } from './frame-files.ts';
import { makeSessionFolders } from './session-folders.ts';

import type { StudioDatabase } from '../sqlite/open-database.ts';
import type { Frame } from '@onart/contracts';
import type { Clock } from '@onart/core';

const AT = '2026-10-18T09:00:00.000Z';
const clock: Clock = { now: () => new Date(AT) };
const PNG = encodePng(4, 4, new Uint8Array(4 * 4 * 4).fill(9));

let dir: string;
let rootA: string;
let rootB: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-move-'));
  rootA = join(dir, 'alpha');
  rootB = join(dir, 'bravo');
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  const projects = makeSqliteProjects(database.db);
  const threads = makeSqliteThreads(database.db);
  for (const [letter, root] of [
    ['a', rootA],
    ['b', rootB],
  ] as const) {
    projects.insert({
      id: `prj_${letter.repeat(10)}`,
      slug: letter,
      name: letter,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(root),
      createdAt: AT,
    });
  }
  threads.insert({
    id: 'thr_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    slug: 'main',
    createdAt: AT,
  });
  makeSqliteTurns(database.db).insert({
    kind: 'import',
    id: 'trn_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    createdAt: AT,
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The frame actions over SQLite and real files, with an imported frame of project A on disk. */
const setup = () => {
  const frames = makeSqliteFrames(database.db);
  const projects = makeSqliteProjects(database.db);
  const threads = makeSqliteThreads(database.db);
  const bus = makeSqliteEventBus({ db: database.db, clock });
  mkdirSync(rootA, { recursive: true });
  const image = join(rootA, 'photo.png');
  const sidecar = join(rootA, 'photo.json');
  writeFileSync(image, PNG);
  writeFileSync(sidecar, '{"old":true}\n');
  const frame: Frame = {
    origin: 'imported',
    id: 'frm_0000000001',
    key: 'a'.repeat(64),
    imageSha256: 'a'.repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    author: 'user',
    mode: 'import',
    width: 4,
    height: 4,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: AT,
    files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
    status: 'active',
    vote: 'like',
  };
  frames.insert(frame);
  const actions = makeFrameActions({
    frames,
    files: makeFrameFiles(),
    journal: makeSqlitePickJournal(database.db),
    assets: makeSqliteAssets(database.db),
    projects,
    bus,
    clock,
    thumbsDir: join(dir, 'data', 'cache', 'thumbs'),
    workspaces: makeSqliteWorkspaces(database.db),
    trash: { gallery: () => dir, sessions: makeSessionFolders(join(dir, 'data')) },
    ids: randomIds,
    relocation: {
      turns: makeSqliteTurns(database.db),
      ensureThread: makeEnsureThread({ threads, projects, ids: randomIds, clock, bus }),
      importLock: makeImportLock(),
      keeps: makeKeepJournal(makeSqliteStudioMeta(database.db)),
      framesInUse: () => [],
      short: (model) => model,
      uploadAsset: makeUploadAsset({
        assets: makeSqliteAssets(database.db),
        files: makeFrameFiles(),
        projects,
        ids: randomIds,
        clock,
      }),
    },
  });
  return { frames, actions, image, sidecar };
};

describe('moving a frame between two output roots over real files and SQLite', () => {
  it('moves the PNG byte for byte, rewrites the sidecar there and leaves nothing behind', async () => {
    const { frames, actions, image, sidecar } = setup();

    await actions.moveFrames({ ids: ['frm_0000000001'], projectId: 'prj_bbbbbbbbbb' });

    const moved = frames.findById('frm_0000000001');
    expect(moved).toMatchObject({ projectId: 'prj_bbbbbbbbbb', vote: 'like' });
    expect(moved?.files.image.win).toBe(join(rootB, 'photo.png'));
    expect(existsSync(image)).toBe(false);
    expect(existsSync(sidecar)).toBe(false);
    expect(readFileSync(join(rootB, 'photo.png')).equals(PNG)).toBe(true);
    const written = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(join(rootB, 'photo.json'), 'utf8')),
    );
    expect(written).toMatchObject({
      id: 'frm_0000000001',
      projectId: 'prj_bbbbbbbbbb',
      threadId: moved?.threadId,
      turnId: moved?.turnId,
      files: { image: { win: join(rootB, 'photo.png') } },
    });
    expect(written).not.toHaveProperty('old');
  });

  it('goes back on an undo, and a name taken in the target gets _v2 on disk and in the row', async () => {
    const { frames, actions } = setup();
    mkdirSync(rootB, { recursive: true });
    writeFileSync(join(rootB, 'photo.json'), '{}\n'); // a stray file already uses the name

    await actions.moveFrames({ ids: ['frm_0000000001'], projectId: 'prj_bbbbbbbbbb' });
    expect(frames.findById('frm_0000000001')?.files.image.win).toBe(join(rootB, 'photo_v2.png'));
    expect(existsSync(join(rootB, 'photo.json'))).toBe(true);

    await actions.moveFrames({ ids: ['frm_0000000001'], projectId: 'prj_aaaaaaaaaa' });
    expect(frames.findById('frm_0000000001')).toMatchObject({
      projectId: 'prj_aaaaaaaaaa',
      turnId: 'trn_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
    });
    // the name it got in B stays: a move never renames back
    expect(frames.findById('frm_0000000001')?.files.image.win).toBe(join(rootA, 'photo_v2.png'));
    expect(readFileSync(join(rootA, 'photo_v2.png')).equals(PNG)).toBe(true);
    expect(existsSync(join(rootB, 'photo_v2.png'))).toBe(false);
  });
});
