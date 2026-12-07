import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { setupCard, stateOf } from '../../testing/card-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import {
  PURGE_FERN as FERN,
  PURGE_THUMBS as THUMBS,
  purgeFrame as frame,
  purgeProjectOf as project,
  setupPurge as setup,
} from '../../testing/purge-project-world.ts';
import { FAKE_TRASH_PLACES } from '../../testing/index.ts';
import { makeMemoryPickJournal } from '../testing/index.ts';
import { makeFrameActions } from './change-frames.ts';

import type { FrameId } from '@onart/contracts';

/** What `frames.purge` and `frames.restore` leave alone or refuse: another workspace's trash, an old gallery's trash, a frame a job reads. */

describe('frames.purge { all } names a workspace', () => {
  it('empties the trash of that workspace alone: another workspace’s trashed frames stay', async () => {
    const third = { ...project('third', 'prj_cccccccccc'), workspaceId: 'wsp_cccccccccc' } as const;
    const s = setup([frame(1, FERN), frame(2, third)], { owners: [FERN, third] });
    await s.trashFrames({ ids: [idOf(1), idOf(2)] });

    expect(await s.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toMatchObject({
      purged: 1,
    });

    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.repo.findById(idOf(2))?.status).toBe('trashed');
    expect(await s.purgeFrames({ all: true, workspaceId: third.workspaceId })).toMatchObject({
      purged: 1,
    });
  });
});

describe('frames.purge after the gallery folder changed without a move', () => {
  /** The frame actions over `s` with the gallery now at `E:\newgallery`: a frame trashed before lies in the old `_trash`. */
  const inNewGallery = (s: ReturnType<typeof setup>) =>
    makeFrameActions({
      frames: s.repo,
      files: s.files,
      journal: makeMemoryPickJournal(),
      assets: s.assets,
      projects: s.projects,
      bus: s.bus,
      clock: s.clock,
      thumbsDir: THUMBS,
      workspaces: s.workspaces,
      trash: { ...FAKE_TRASH_PLACES, gallery: () => 'E:\\newgallery' },
      ids: s.ids,
    });

  it('purges a frame trashed into the old gallery’s _trash', async () => {
    const s = setup([frame(1, FERN)]);
    await s.trashFrames({ ids: [idOf(1)] });

    expect(await inNewGallery(s).purgeFrames({ ids: [idOf(1)] })).toMatchObject({ purged: 1 });

    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect([...s.files.disk.keys()].filter((path) => path.includes('_trash'))).toEqual([]);
  });

  it('still refuses a file that has a _trash higher up but not as its parent folder', async () => {
    const s = setup([frame(1, FERN)]);
    await s.trashFrames({ ids: [idOf(1)] });
    const row = s.repo.findById(idOf(1));
    if (row === undefined) {
      throw new Error('a frame expected');
    }
    const deep = 'E:\\gallery\\_trash\\sub\\n1.png';
    s.files.addImage(deep, { sha256: 'c'.repeat(64), format: 'png', width: 512, height: 640 });
    s.repo.update({ ...row, files: { ...row.files, image: { win: deep, wsl: '/x' } } });
    const before = [...s.files.disk.keys()].sort();

    await expect(inNewGallery(s).purgeFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(s.repo.findById(idOf(1))?.status).toBe('trashed');
  });
});

describe('a trashed frame a live job reads', () => {
  /** Frames 1..3 of a card, 2 and 3 trashed alone; a job reads 2 until `inUse` is emptied. */
  const readWorld = async () => {
    const inUse: FrameId[] = [];
    const w = setupCard({ inUse });
    await w.trashFrames({ ids: [idOf(2)] });
    await w.trashFrames({ ids: [idOf(3)] });
    inUse.push(idOf(2));
    return { w, inUse };
  };

  it('is not purged by name: the call is refused before a file goes, and runs once the job is over', async () => {
    const { w, inUse } = await readWorld();
    const before = [...w.memory.disk.keys()].sort();

    await expect(w.purgeFrames({ ids: [idOf(3), idOf(2)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(2)] },
    });

    expect([...w.memory.disk.keys()].sort()).toEqual(before);
    inUse.length = 0;
    expect(await w.purgeFrames({ ids: [idOf(3), idOf(2)] })).toMatchObject({ purged: 2 });
  });

  it('stays in the trash when the whole trash is emptied; the others go', async () => {
    const { w } = await readWorld();

    expect(await w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toMatchObject({
      purged: 1,
    });

    expect(stateOf(w, 2, 3)).toEqual(['trashed/version', 'purged/version']);
  });

  it('is not restored either, in place or into a project: nothing moves from under the job', async () => {
    const { w } = await readWorld();
    const before = [...w.memory.disk.keys()].sort();

    await expect(w.restoreFrames({ ids: [idOf(2)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use' },
    });
    await expect(
      w.restoreFrames({ ids: [idOf(2)], projectId: 'prj_bbbbbbbbbb' }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'in-use' } });

    expect([...w.memory.disk.keys()].sort()).toEqual(before);
    expect(stateOf(w, 2)).toEqual(['trashed/version']);
  });
});
