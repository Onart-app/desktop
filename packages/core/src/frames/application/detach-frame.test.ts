import { describe, expect, it } from 'vitest';

import { frame, idOf, setup } from '../../testing/frame-actions-world.ts';

const MARKS = { vote: 'like', favorite: true, comment: 'keep' } as const;
const PROJECT_ID = 'prj_aaaaaaaaaa';

/** Card 1 holds the user's marks and has the versions 2 and 3; card 4 stands before it. `author` made the versions. */
const cardOfThree = (author: 'user' | 'agent:fern' = 'user') => {
  const world = setup([frame(1, { ...MARKS, parentId: idOf(2) }), frame(4)]);
  world.repo.insert(frame(2, { cardId: idOf(1), author }), { asMain: false });
  world.repo.insert(frame(3, { cardId: idOf(1), author }), { asMain: false });
  return world;
};

describe('frames.detach', () => {
  it('takes a version out of its card as a clean card right after the old one, and loses nothing', async () => {
    const { detachFrame, repo, bus, journal } = cardOfThree();
    const before = repo.findById(idOf(2));

    const { items } = await detachFrame({ id: idOf(2) });

    const [detached] = items;
    expect(detached).toMatchObject({ id: idOf(2), files: before?.files });
    expect(detached?.cardId).not.toBe(idOf(1));
    expect(repo.versionsOf(detached?.cardId ?? idOf(1)).map((row) => row.id)).toEqual([idOf(2)]);
    expect(detached).not.toHaveProperty('vote');
    expect(detached).not.toHaveProperty('main');
    expect(detached?.parentId).toBe(before?.parentId);
    expect(repo.findById(idOf(1))).toMatchObject(MARKS);
    expect(repo.versionsOf(idOf(1)).map((row) => row.id)).toEqual([idOf(1), idOf(3)]);
    expect(repo.listOrder(PROJECT_ID).map((place) => place.id)).toEqual([
      idOf(4),
      idOf(1),
      idOf(2),
    ]);
    expect(bus.events.map((event) => event.type)).toEqual(['frame.updated', 'frames.reordered']);
    expect(journal.entries).toEqual([]);
  });

  it('passes the main of a card of three with its marks to its base first, so the card keeps an active main', async () => {
    const { detachFrame, repo, bus } = cardOfThree();

    const { items } = await detachFrame({ id: idOf(1) });

    expect(items[0]).toMatchObject({ id: idOf(1) });
    expect(items[0]?.cardId).not.toBe(idOf(1));
    const left = repo.versionsOf(idOf(1));
    expect(left.map((row) => row.id)).toEqual([idOf(2), idOf(3)]);
    expect(repo.findById(idOf(2))).toMatchObject(MARKS);
    expect(repo.findById(idOf(2))).not.toHaveProperty('main');
    expect(repo.findById(idOf(1))).not.toHaveProperty('vote');
    expect(repo.listOrder(PROJECT_ID).map((place) => place.id)).toEqual([
      idOf(4),
      idOf(2),
      idOf(1),
    ]);
    expect(bus.events.map((event) => event.type)).toEqual([
      'frame.mainChanged',
      'frame.updated',
      'frames.reordered',
    ]);
  });

  it('refuses a card of one, a frame in the trash, and an agent on a card that holds a row of the user’s', async () => {
    const { detachFrame, repo, bus } = cardOfThree();

    await expect(detachFrame({ id: idOf(4) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(detachFrame({ id: idOf(9) })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(detachFrame({ id: idOf(2), author: 'agent:fern' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'user-card' },
    });
    repo.update({
      ...repo.findById(idOf(3)),
      status: 'trashed',
      trashedFrom: { path: 'x.png' },
    } as never);
    repo.update({
      ...repo.findById(idOf(2)),
      status: 'trashed',
      trashedFrom: { path: 'y.png' },
    } as never);
    await expect(detachFrame({ id: idOf(1) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    expect(repo.versionsOf(idOf(1))).toHaveLength(3);
    expect(bus.events).toEqual([]);
  });
});
