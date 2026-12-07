import { describe, expect, it, vi } from 'vitest';

import {
  PURGE_FERN as FERN,
  PURGE_OTHER as OTHER,
  purgeAsset as asset,
  purgeFrame as frame,
  purgeIdOf as idOf,
  purgeProjectOf as project,
  setupPurge as setup,
} from '../../testing/purge-project-world.ts';
import { SOFT_TOMBSTONE_KEEP_MS } from '../../frames/index.ts';
import { makeProjectDelete, makeTrashProject, makeUndeleteProject } from './trash-project.ts';

import type { Asset, Frame } from '@onart/contracts';

/** `projects.delete` to the trash and `projects.undelete` over the frame actions' fakes. */

const REFS = `${FERN.outputRoot.win}\\.onart\\refs`;

const world = (
  frames: Frame[],
  assets: Asset[] = [],
  flags: { busy?: boolean; relocation?: boolean } = {},
) => {
  const s = setup(frames, { assets, relocation: flags.relocation === true });
  const trash = makeTrashProject({
    projects: s.projects,
    workspaces: s.workspaces,
    bus: s.bus,
    clock: s.clock,
    busy: () => flags.busy ?? false,
    quiet: (_id, work) => Promise.try(work),
    trashFrames: s.trashProject,
  });
  const undelete = makeUndeleteProject({
    projects: s.projects,
    workspaces: s.workspaces,
    bus: s.bus,
  });
  return { ...s, trash, undelete };
};

describe('the trash path of projects.delete', () => {
  it('trashes every frame, keeps assets and place, and undelete + restore bring it all back', async () => {
    const ref = asset('a', FERN, `${REFS}\\a.png`);
    const w = world([frame(1, FERN), frame(2, FERN, 't'), frame(3, OTHER)], [ref]);
    const place = w.projects.places.get(FERN.id);
    w.bus.events.length = 0;

    const result = await w.trash({ id: FERN.id });

    expect(result).toMatchObject({ id: FERN.id, frames: 0, assets: 0 });
    expect(result.trashed?.toSorted()).toEqual([idOf(1), idOf(2)]);
    expect(w.projects.list().map((one) => one.slug)).toEqual(['other']);
    expect(w.projects.findSoftTombstone(FERN.id)).toMatchObject({ slug: 'fern' });
    expect(w.projects.findTombstone(FERN.id)?.slug).toBe(`~deleted-${FERN.id}`);
    expect(w.repo.findById(idOf(1))).toMatchObject({ status: 'trashed' });
    expect(w.repo.findById(idOf(2))).toMatchObject({
      status: 'trashed',
      trashedFrom: { path: 't\\n2.png' },
    });
    expect(w.repo.findById(idOf(3))?.status).toBe('active');
    // nothing but the frames: the reference's row and file stay
    expect(w.assets.listByProject(FERN.id)).toHaveLength(1);
    expect(w.files.disk.has(ref.path.win)).toBe(true);
    expect(w.bus.events.filter((event) => event.type === 'project.deleted')).toHaveLength(1);

    const back = await w.undelete({ id: FERN.id });

    expect(back).toMatchObject({ id: FERN.id, slug: 'fern' });
    expect(w.projects.places.get(FERN.id)).toBe(place);
    expect(w.projects.list().map((one) => one.slug)).toContain('fern');
    expect(w.bus.events.at(-1)).toMatchObject({ type: 'project.created' });
    const { items } = await w.restoreFrames({ ids: result.trashed ?? [] });
    expect(items.map((one) => one.status)).toEqual(['active', 'active']);
    expect(items.map((one) => one.files.image.win).toSorted()).toEqual([
      'E:\\gallery\\fern\\n1.png',
      'E:\\gallery\\fern\\t\\n2.png',
    ]);
    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
  });

  it('refuses a busy project and moves nothing', async () => {
    const w = world([frame(1, FERN)], [], { busy: true });

    await expect(w.trash({ id: FERN.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });

    expect(w.projects.list().map((one) => one.slug)).toContain('fern');
    expect(w.repo.findById(idOf(1))?.status).toBe('active');
  });

  it('reopens the project when a frame fails midway, and a retry trashes what is left', async () => {
    const w = world([frame(1, FERN), frame(2, FERN), frame(3, FERN)]);
    const moveIn = w.files.moveIn.bind(w.files);
    let calls = 0;
    w.files.moveIn = (source, target) => {
      calls += 1;
      return calls === 3 ? Promise.reject(new Error('disk')) : moveIn(source, target);
    };

    await expect(w.trash({ id: FERN.id })).rejects.toThrow('disk');

    expect(w.projects.findById(FERN.id)).toBeDefined();
    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
    const statuses = [1, 2, 3].map((n) => w.repo.findById(idOf(n))?.status);
    expect(statuses.filter((status) => status === 'trashed')).toHaveLength(1);

    w.files.moveIn = moveIn;
    const again = await w.trash({ id: FERN.id });

    // the retry is the same act: the undo gets the frames of the first try too
    expect(again.trashed?.toSorted()).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect([1, 2, 3].map((n) => w.repo.findById(idOf(n))?.status)).toEqual([
      'trashed',
      'trashed',
      'trashed',
    ]);
    expect(w.projects.findSoftTombstone(FERN.id)).toBeDefined();
  });

  it('names a card by its main, and restoring the main brings its versions back', async () => {
    const version = { cardId: idOf(1), main: false, parentId: idOf(1) } as Partial<Frame>;
    const main = { cardId: idOf(1) } as Partial<Frame>;
    const w = world([frame(1, FERN, '', main), frame(2, FERN, '', version)]);

    const { trashed } = await w.trash({ id: FERN.id });

    expect(trashed).toEqual([idOf(1)]);
    expect(w.repo.findById(idOf(2))?.status).toBe('trashed');
    await w.undelete({ id: FERN.id });
    await w.restoreFrames({ ids: trashed ?? [] });
    expect(w.repo.findById(idOf(2))).toMatchObject({ status: 'active', main: false });
  });

  it('journals the frames for the agent that asked', async () => {
    const w = world([frame(1, FERN)]);
    w.bus.events.length = 0;

    await w.trash({ id: FERN.id, author: 'agent:cli' });

    expect(w.bus.events.find((event) => event.type === 'pick.changed')).toMatchObject({
      data: { author: 'agent:cli', action: 'trash' },
    });
  });

  it('takes an empty project the same way: a tombstone with no frame and no asset, ended at the next start', async () => {
    const w = world([]);

    const result = await w.trash({ id: FERN.id });

    expect(result.trashed).toEqual([]);
    expect(w.projects.findSoftTombstone(FERN.id)).toBeDefined();
    expect((await w.undelete({ id: FERN.id })).slug).toBe('fern');

    await w.trash({ id: FERN.id });

    expect(await w.endEmptyTombstones()).toBe(1);
    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
  });

  it('keeps a frameless soft tombstone that holds references through a restart inside the window, and ends it with its files after', async () => {
    const ref = asset('a', FERN, `${REFS}\\a.png`);
    const w = world([], [ref]);
    await w.trash({ id: FERN.id });
    const deleted = Date.parse('2026-10-18T09:00:00.000Z');

    w.clock.set(new Date(deleted + SOFT_TOMBSTONE_KEEP_MS - 1).toISOString());

    expect(await w.endEmptyTombstones()).toBe(0);
    expect(w.projects.findSoftTombstone(FERN.id)).toBeDefined();
    expect(w.files.disk.has(ref.path.win)).toBe(true);

    w.clock.set(new Date(deleted + SOFT_TOMBSTONE_KEEP_MS + 1).toISOString());

    expect(await w.endEmptyTombstones()).toBe(1);
    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
    expect(w.files.disk.has(ref.path.win)).toBe(false);
  });
});

describe('the end of a soft tombstone', () => {
  it('removes its reference files with its last trashed frame, but not one another project names', async () => {
    const own = asset('a', FERN, `${REFS}\\own.png`);
    const shared = asset('b', FERN, `${REFS}\\shared.png`, 'e');
    const alike = asset('c', OTHER, `${REFS}\\shared.png`, 'e');
    const w = world([frame(1, FERN), frame(2, FERN)], [own, shared, alike]);
    await w.trash({ id: FERN.id });

    await w.purgeFrames({ ids: [idOf(1)] });
    expect(w.projects.findTombstone(FERN.id)).toBeDefined();
    expect(w.files.disk.has(own.path.win)).toBe(true);

    await w.purgeFrames({ ids: [idOf(2)] });

    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
    expect(w.files.disk.has(own.path.win)).toBe(false);
    expect(w.files.disk.has(shared.path.win)).toBe(true);
  });

  it('removes the emptied folders and the root named as the slug when nothing else is left', async () => {
    const own = asset('a', FERN, `${REFS}\\own.png`);
    const w = world([frame(1, FERN, 't')], [own]);
    await w.trash({ id: FERN.id });
    for (const folder of [REFS, 'E:\\gallery\\fern\\t', FERN.outputRoot.win]) {
      w.files.makeFolder(folder);
    }

    await w.purgeFrames({ ids: [idOf(1)] });

    expect(w.files.disk.has(own.path.win)).toBe(false);
    expect(w.files.removedFolders).toEqual(
      expect.arrayContaining([REFS, 'E:\\gallery\\fern\\t', FERN.outputRoot.win]),
    );
  });

  it('ends when its last frame is restored into another project', async () => {
    const own = asset('a', FERN, `${REFS}\\own.png`);
    const w = world([frame(1, FERN)], [own], { relocation: true });
    await w.trash({ id: FERN.id });

    await w.restoreFrames({ ids: [idOf(1)], projectId: OTHER.id });

    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
    expect(w.files.disk.has(own.path.win)).toBe(false);
  });

  it('leaves a burial made before (no soft mark) as it was: rows only', async () => {
    const own = asset('a', FERN, `${REFS}\\own.png`);
    const w = world([frame(1, FERN)], [own]);
    await w.trashFrames({ ids: [idOf(1)] });
    w.projects.bury(FERN.id, '2026-10-29T00:00:00.000Z');

    expect(w.projects.findSoftTombstone(FERN.id)).toBeUndefined();
    await w.purgeFrames({ ids: [idOf(1)] });

    expect(w.projects.findTombstone(FERN.id)).toBeUndefined();
    // a burial of the old kind owes no file: its project's delete took them
    expect(w.files.disk.has(own.path.win)).toBe(true);
  });
});

describe('projects.undelete', () => {
  it('gives the slug back with -2 when another project took it since', async () => {
    const w = world([frame(1, FERN)]);
    await w.trash({ id: FERN.id });
    w.projects.insert({ ...project('fern', 'prj_cccccccccc'), name: 'Another' });

    const back = await w.undelete({ id: FERN.id });

    expect(back.slug).toBe('fern-2');
  });

  it('never refuses a name a new project took since: it comes back under the first free one', async () => {
    const w = world([frame(1, FERN)]);
    await w.trash({ id: FERN.id });
    w.projects.insert({ ...project('again', 'prj_cccccccccc'), name: FERN.name });

    const back = await w.undelete({ id: FERN.id });

    expect(back.name).toBe(`${FERN.name} 2`);
    expect(w.projects.findById(FERN.id)?.name).toBe(`${FERN.name} 2`);
    expect(w.projects.findSoftTombstone(FERN.id)).toBeUndefined();
  });

  it('keeps its own name when nothing took it', async () => {
    const w = world([frame(1, FERN)]);
    await w.trash({ id: FERN.id });

    expect((await w.undelete({ id: FERN.id })).name).toBe(FERN.name);
  });

  it.each([
    ['a live project', OTHER.id],
    ['an unknown one', 'prj_zzzzzzzzzz' as const],
  ])('answers NOT_FOUND for %s', async (_name, id) => {
    const w = world([frame(1, FERN)]);

    await expect(w.undelete({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('answers NOT_FOUND for a tombstone that ended and for an old full burial', async () => {
    const w = world([frame(1, FERN), frame(2, OTHER)]);
    await w.trash({ id: FERN.id });
    await w.purgeFrames({ ids: [idOf(1)] });
    await expect(w.undelete({ id: FERN.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await w.trashFrames({ ids: [idOf(2)] });
    w.projects.bury(OTHER.id, '2026-10-29T00:00:00.000Z');
    await expect(w.undelete({ id: OTHER.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('makeProjectDelete', () => {
  it('purges with purge or ifEmpty and trashes otherwise', async () => {
    const purge = vi.fn(() => Promise.resolve({ id: FERN.id, frames: 1, assets: 0 }));
    const trash = vi.fn(() => Promise.resolve({ id: FERN.id, frames: 0, assets: 0 }));
    const route = makeProjectDelete(
      { purge, trash },
      {
        projects: { findById: () => undefined },
        ensureCollection: () => Promise.resolve(undefined),
      },
    );

    await route({ id: FERN.id });
    await route({ id: FERN.id, purge: true });
    await route({ id: FERN.id, ifEmpty: true });

    expect(trash).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledTimes(2);
  });

  it('asks for an empty project in the workspace the deleted one was in, after either path', async () => {
    const purge = vi.fn(() => Promise.resolve({ id: FERN.id, frames: 1, assets: 0 }));
    const trash = vi.fn(() => Promise.resolve({ id: FERN.id, frames: 0, assets: 0 }));
    const ensureCollection = vi.fn(() => Promise.resolve(undefined));
    const route = makeProjectDelete(
      { purge, trash },
      { projects: { findById: () => FERN }, ensureCollection },
    );

    await route({ id: FERN.id });
    await route({ id: FERN.id, purge: true });

    expect(ensureCollection.mock.calls).toEqual([[FERN.workspaceId], [FERN.workspaceId]]);
  });

  it('asks for nothing when the delete is refused', async () => {
    const refuse = vi.fn(() => Promise.reject(new Error('busy')));
    const ensureCollection = vi.fn(() => Promise.resolve(undefined));
    const route = makeProjectDelete(
      { purge: refuse, trash: refuse },
      { projects: { findById: () => FERN }, ensureCollection },
    );

    await expect(route({ id: FERN.id })).rejects.toThrow('busy');

    expect(ensureCollection).not.toHaveBeenCalled();
  });
});
