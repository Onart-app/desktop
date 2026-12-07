/** The collection use cases over the fakes: the favourites' mechanic over a named list per workspace. */
import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { A, SESSION, SESSION_WORKSPACE, T1, frameOf } from '../../testing/move-world.ts';
import { makeMemoryCollections } from '../testing/index.ts';
import {
  makeAddCollection,
  makeDeleteCollection,
  makeListCollections,
  makePutInCollection,
  makeRenameCollection,
  makeTakeFromCollection,
} from './collections.ts';
import { makeListFrames } from './get-frame.ts';

import type { Frame } from '@onart/contracts';

const world = (frames: Frame[]) => {
  const clock = makeFixedClock('2026-11-04T09:00:00.000Z');
  const projects = makeMemoryProjects();
  projects.insert(A);
  projects.insert(SESSION);
  const repo = makeMemoryFrames();
  for (const one of frames) {
    repo.insert(one, { asMain: one.main !== false });
  }
  const bus = makeMemoryEventBus(clock);
  const deps = {
    collections: makeMemoryCollections(repo),
    frames: repo,
    projects,
    workspaces: makeMemoryWorkspaces([SESSION_WORKSPACE]),
    ids: makeSequentialIds(),
    clock,
    bus,
  };
  return {
    repo,
    bus,
    list: makeListCollections(deps),
    add: makeAddCollection(deps),
    rename: makeRenameCollection(deps),
    remove: makeDeleteCollection(deps),
    put: makePutInCollection(deps),
    take: makeTakeFromCollection(deps),
    frames: makeListFrames({ frames: repo }),
  };
};

const needed = (w: ReturnType<typeof world>, id: Frame['id']): Frame => {
  const found = w.repo.findById(id);
  if (found === undefined) {
    throw new Error(`No frame ${id}`);
  }
  return found;
};

const events = (w: ReturnType<typeof world>) => w.bus.events.map((event) => event.type);

describe('collections', () => {
  it('adds one to the first normal workspace, announces it, and lists it with its count', async () => {
    const w = world([]);
    const made = await w.add({ name: 'Cast' });
    expect(made).toMatchObject({ name: 'Cast', workspaceId: MAIN_WORKSPACE_ID, count: 0 });
    expect(await w.list({})).toEqual([made]);
    expect(events(w)).toEqual(['collection.changed']);
  });

  it('refuses a name the workspace has in any letter case, and the anonymous session', async () => {
    const w = world([]);
    await w.add({ name: 'Styles' });
    await expect(w.add({ name: 'styles' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'name-taken' },
    });
    await expect(
      w.add({ name: 'Someone', workspaceId: SESSION_WORKSPACE.id }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'anonymous' } });
    expect(events(w)).toHaveLength(1);
  });

  it('renames (the same name sends nothing) and deletes with its list, leaving the frames', async () => {
    const w = world([frameOf(1, T1)]);
    const made = await w.add({ name: 'People' });
    await w.put({ id: made.id, frameIds: [idOf(1)] });
    expect(await w.rename({ id: made.id, name: 'People' })).toEqual({ ...made, count: 1 });
    expect(await w.rename({ id: made.id, name: 'Heroes' })).toMatchObject({ name: 'Heroes' });
    await w.remove({ id: made.id });
    expect(await w.list({})).toEqual([]);
    expect(w.repo.findById(idOf(1))?.status).toBe('active');
    await expect(w.remove({ id: made.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(events(w)).toEqual([
      'collection.changed',
      'collection.changed',
      'collection.changed',
      'collection.changed',
    ]);
  });

  it('puts frames in and takes them out, the list finds them, and a call that changes nothing sends nothing', async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1)]);
    const made = await w.add({ name: 'Об’єкти' });
    const put = await w.put({ id: made.id, frameIds: [idOf(1), idOf(2)] });
    expect(put.changed).toEqual([idOf(1), idOf(2)]);
    expect(put.collection.count).toBe(2);
    expect((await w.frames({ collection: made.id })).items.map((item) => item.id)).toEqual([
      idOf(2),
      idOf(1),
    ]);
    const before = w.bus.events.length;
    expect((await w.put({ id: made.id, frameIds: [idOf(1)] })).changed).toEqual([]);
    expect((await w.take({ id: made.id, frameIds: [idOf(1)] })).changed).toEqual([idOf(1)]);
    expect((await w.take({ id: made.id, frameIds: [idOf(1)] })).changed).toEqual([]);
    expect(w.bus.events.length).toBe(before + 1);
    expect((await w.frames({ collection: made.id })).items.map((item) => item.id)).toEqual([
      idOf(2),
    ]);
  });

  it('acts on the main of a card when given a version', async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1, { cardId: idOf(1), main: false })]);
    const made = await w.add({ name: 'Версії' });
    expect((await w.put({ id: made.id, frameIds: [idOf(2)] })).changed).toEqual([idOf(1)]);
  });

  it('moves with the card when its main passes to another version, and ends with a purge', async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1, { cardId: idOf(1), main: false })]);
    const made = await w.add({ name: 'Версії' });
    await w.put({ id: made.id, frameIds: [idOf(1)] });
    w.repo.setMain(idOf(2));
    expect(w.repo.members.get(made.id)).toEqual(new Set([idOf(2)]));
    w.repo.update({ ...needed(w, idOf(2)), status: 'purged' });
    expect(w.repo.members.get(made.id)).toEqual(new Set());
  });

  it('refuses before changing anything: an unknown frame or collection, a frame of the session, a purged frame', async () => {
    const w = world([
      frameOf(1, T1),
      frameOf(2, T1, { projectId: SESSION.id }),
      frameOf(3, T1, { status: 'purged' }),
    ]);
    const made = await w.add({ name: 'Усе' });
    const put = (...ids: number[]) => w.put({ id: made.id, frameIds: ids.map(idOf) });
    await expect(put(1, 9)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(put(1, 2)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
    await expect(put(1, 3)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(w.put({ id: 'col_zzzzzzzzzz', frameIds: [idOf(1)] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(w.repo.members.get(made.id)).toEqual(new Set());
    expect(events(w)).toEqual(['collection.changed']);
  });
});
