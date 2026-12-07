import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { makeFrameActions, makeListFrames } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from '../sqlite/asset-repository.ts';
import { randomIds } from '../ids/random-ids.ts';
import { makeSqliteEventBus } from '../sqlite/sqlite-event-bus.ts';
import { makeSqliteFrames } from '../sqlite/frame-repository.ts';
import { openStudioDatabase } from '../sqlite/open-database.ts';
import { makeSqlitePickJournal } from '../sqlite/pick-journal.ts';
import { makeSqliteProjects } from '../sqlite/project-repository.ts';
import { makeSqliteThreads } from '../sqlite/thread-repository.ts';
import { makeSqliteWorkspaces } from '../sqlite/workspace-repository.ts';
import { encodePng } from '../stub/png.ts';
import { makeFrameFiles } from './frame-files.ts';
import { makeSessionFolders } from './session-folders.ts';

import type { StudioDatabase } from '../sqlite/open-database.ts';
import type { Frame } from '@onart/contracts';
import type { Clock } from '@onart/core';

const AT = '2026-10-17T09:00:00.000Z';
const clock: Clock = { now: () => new Date(AT) };
const PNG = encodePng(4, 4, new Uint8Array(4 * 4 * 4).fill(7));

let dir: string;
let root: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-trash-'));
  root = join(dir, 'out');
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows(root),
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

/** Lists every file under `base` as a path relative to it, folders walked, sorted. */
const tree = (base: string, prefix = ''): string[] =>
  readdirSync(join(base, prefix), { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? tree(base, join(prefix, entry.name))
        : [join(prefix, entry.name).replaceAll('\\', '/')],
    )
    .sort();

/** `folder` is the frame's folder below the root: the conversation's (older frames) or none. */
const setup = (folder = 'red-scarf') => {
  const frames = makeSqliteFrames(database.db);
  const journal = makeSqlitePickJournal(database.db);
  const bus = makeSqliteEventBus({ db: database.db, clock });
  const files = makeFrameFiles();
  mkdirSync(join(root, folder), { recursive: true });
  const image = join(root, folder, 'red-scarf_stub_s1.png');
  const sidecar = join(root, folder, 'red-scarf_stub_s1.json');
  writeFileSync(image, PNG);
  writeFileSync(sidecar, '{"id":"frm_0000000001"}\n');
  const frame: Frame = {
    origin: 'generated',
    id: 'frm_0000000001',
    key: '1'.repeat(64),
    imageSha256: 'c'.repeat(64),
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
    prompt: 'x',
    promptResolved: 'x',
    negative: '',
    seed: 1,
    width: 4,
    height: 4,
    steps: 6,
    cfg: 3,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: [],
    timings: { queueMs: 1, runMs: 2 },
    createdAt: AT,
    files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
    status: 'active',
  };
  frames.insert(frame);
  const actions = makeFrameActions({
    frames,
    files,
    journal,
    assets: makeSqliteAssets(database.db),
    projects: makeSqliteProjects(database.db),
    bus,
    clock,
    thumbsDir: join(dir, 'data', 'cache', 'thumbs'),
    workspaces: makeSqliteWorkspaces(database.db),
    // the gallery is the temp folder: the project root `out` lies in it, the shared trash beside it
    trash: { gallery: () => dir, sessions: makeSessionFolders(join(dir, 'data')) },
    ids: randomIds,
  });
  return { frames, journal, bus, actions, image, sidecar, list: makeListFrames({ frames }) };
};

describe('trash and restore over real files and SQLite', () => {
  it('moves the PNG and the sidecar into the gallery’s _trash and back, the PNG byte for byte, deleting nothing', async () => {
    const { frames, actions, image, sidecar, journal, bus, list } = setup();
    expect(tree(root)).toEqual([
      'red-scarf/red-scarf_stub_s1.json',
      'red-scarf/red-scarf_stub_s1.png',
    ]);

    await actions.trashFrames({ ids: ['frm_0000000001'] });
    expect(existsSync(image)).toBe(false);
    expect(existsSync(sidecar)).toBe(false);
    expect(tree(join(dir, '_trash'))).toEqual(['red-scarf_stub_s1.json', 'red-scarf_stub_s1.png']);
    const trashedImage = join(dir, '_trash', 'red-scarf_stub_s1.png');
    expect(readFileSync(trashedImage).equals(PNG)).toBe(true);
    expect(
      JSON.parse(readFileSync(join(dir, '_trash', 'red-scarf_stub_s1.json'), 'utf8')),
    ).toMatchObject({
      trashedFrom: { path: 'red-scarf\\red-scarf_stub_s1.png' },
      files: { image: pathPairFromWindows(trashedImage) },
    });
    expect(frames.findById('frm_0000000001')).toMatchObject({
      status: 'trashed',
      trashedFrom: { path: 'red-scarf\\red-scarf_stub_s1.png' },
      files: { image: pathPairFromWindows(trashedImage) },
    });
    expect((await list({ projectId: 'prj_aaaaaaaaaa' })).items).toEqual([]);
    expect((await list({ trashed: true })).items.map((item) => item.id)).toEqual([
      'frm_0000000001',
    ]);

    await actions.restoreFrames({ ids: ['frm_0000000001'] });
    expect(tree(root)).toEqual([
      'red-scarf/red-scarf_stub_s1.json',
      'red-scarf/red-scarf_stub_s1.png',
    ]);
    expect(readFileSync(image).equals(PNG)).toBe(true);
    const restored = JSON.parse(readFileSync(sidecar, 'utf8')) as Record<string, unknown>;
    expect(restored).toMatchObject({
      id: 'frm_0000000001',
      files: { image: pathPairFromWindows(image) },
    });
    expect(restored).not.toHaveProperty('trashedFrom');
    expect(frames.findById('frm_0000000001')).toMatchObject({
      status: 'active',
      files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
    });
    expect(journal.list().map((entry) => entry.action)).toEqual(['trash', 'restore']);
    expect(bus.readAfter(0).map((event) => event.type)).toEqual([
      'pick.changed',
      'frame.updated',
      'pick.changed',
      'frame.updated',
    ]);
  });

  it('trashes and restores a frame saved straight in the project root, the newer layout', async () => {
    const { frames, actions, image, sidecar } = setup('');
    expect(tree(root)).toEqual(['red-scarf_stub_s1.json', 'red-scarf_stub_s1.png']);

    await actions.trashFrames({ ids: ['frm_0000000001'] });
    expect(tree(root)).toEqual([]);
    expect(readFileSync(join(dir, '_trash', 'red-scarf_stub_s1.png')).equals(PNG)).toBe(true);

    await actions.restoreFrames({ ids: ['frm_0000000001'] });
    expect(tree(root)).toEqual(['red-scarf_stub_s1.json', 'red-scarf_stub_s1.png']);
    expect(frames.findById('frm_0000000001')).toMatchObject({
      status: 'active',
      files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
    });
  });

  it('never replaces a file: a taken name in _trash gives the pair a free one together', async () => {
    const { frames, actions } = setup();
    mkdirSync(join(dir, '_trash'), { recursive: true });
    const squatter = join(dir, '_trash', 'red-scarf_stub_s1.json');
    writeFileSync(squatter, 'mine');

    await actions.trashFrames({ ids: ['frm_0000000001'] });

    expect(readFileSync(squatter, 'utf8')).toBe('mine');
    expect(tree(join(dir, '_trash'))).toEqual([
      'red-scarf_stub_s1.json',
      'red-scarf_stub_s1_v2.json',
      'red-scarf_stub_s1_v2.png',
    ]);
    expect(frames.findById('frm_0000000001')?.files.image.win).toBe(
      join(dir, '_trash', 'red-scarf_stub_s1_v2.png'),
    );
  });

  it('likes a frame in the index and the journal without touching its files', async () => {
    const { frames, actions, journal } = setup();
    await actions.voteFrames({ ids: ['frm_0000000001'], vote: 'like', author: 'agent:fern' });
    expect(frames.findById('frm_0000000001')?.vote).toBe('like');
    expect(tree(root)).toEqual([
      'red-scarf/red-scarf_stub_s1.json',
      'red-scarf/red-scarf_stub_s1.png',
    ]);
    expect(journal.list()).toEqual([
      {
        seq: 1,
        frameId: 'frm_0000000001',
        threadId: 'thr_aaaaaaaaaa',
        action: 'like',
        author: 'agent:fern',
        at: AT,
      },
    ]);
  });

  it('deletes a trashed frame for good: PNG, sidecar and previews are gone, everything else stays, the row stays', async () => {
    const { frames, actions, bus, journal, list } = setup();
    // a second frame that stays active, a stray file in the trash and the previews of both frames
    const thumbs = join(dir, 'data', 'cache', 'thumbs');
    mkdirSync(thumbs, { recursive: true });
    for (const name of [
      'frm_0000000001_256.webp',
      'frm_0000000001_768.webp',
      'frm_0000000002_256.webp',
    ]) {
      writeFileSync(join(thumbs, name), 'webp');
    }
    mkdirSync(join(root, '_trash'), { recursive: true });
    writeFileSync(join(root, '_trash', 'stray.png'), 'the user put this here');
    writeFileSync(join(root, 'red-scarf', 'other_s2.png'), PNG);
    await actions.trashFrames({ ids: ['frm_0000000001'] });
    const events = bus.readAfter(0).length;

    const result = await actions.purgeFrames({ ids: ['frm_0000000001'] });

    expect(result).toEqual({ purged: 1, ids: ['frm_0000000001'] });
    expect(tree(root)).toEqual(['_trash/stray.png', 'red-scarf/other_s2.png']);
    expect(tree(thumbs)).toEqual(['frm_0000000002_256.webp']);
    expect(existsSync(root)).toBe(true);
    expect(frames.findById('frm_0000000001')).toMatchObject({ status: 'purged', prompt: 'x' });
    expect((await list({ projectId: 'prj_aaaaaaaaaa' })).items).toEqual([]);
    expect((await list({ trashed: true })).items).toEqual([]);
    expect(frames.listPicked({ projectId: 'prj_aaaaaaaaaa' })).toEqual([]);
    expect(journal.list().map((entry) => entry.action)).toEqual(['trash', 'purge']);
    const after = bus.readAfter(0).slice(events);
    expect(after.map((event) => event.type)).toEqual(['pick.changed', 'frame.updated']);
    expect(after[1]?.data).toEqual({ ids: ['frm_0000000001'] });
  });

  it('refuses an active frame and deletes nothing', async () => {
    const { frames, actions } = setup();

    await expect(actions.purgeFrames({ ids: ['frm_0000000001'] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'not-trashed', ids: ['frm_0000000001'] },
    });
    await expect(
      actions.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID }),
    ).resolves.toEqual({ purged: 0, ids: [] });

    expect(tree(root)).toEqual([
      'red-scarf/red-scarf_stub_s1.json',
      'red-scarf/red-scarf_stub_s1.png',
    ]);
    expect(frames.findById('frm_0000000001')?.status).toBe('active');
  });

  it('empties the trash with all: true, and a retry after a vanished file still finishes', async () => {
    const { frames, actions } = setup('');
    await actions.trashFrames({ ids: ['frm_0000000001'] });
    // a file already gone by hand: the purge does not stop on it
    rmSync(join(dir, '_trash', 'red-scarf_stub_s1.json'));

    await expect(
      actions.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID }),
    ).resolves.toEqual({ purged: 1, ids: ['frm_0000000001'] });

    expect(tree(root)).toEqual([]);
    expect(tree(join(dir, '_trash'))).toEqual([]);
    expect(existsSync(root)).toBe(true);
    expect(frames.findById('frm_0000000001')?.status).toBe('purged');
  });
});
