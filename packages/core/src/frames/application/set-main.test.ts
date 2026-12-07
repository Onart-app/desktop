import { describe, expect, it } from 'vitest';

import { frame, idOf, setup } from '../../testing/frame-actions-world.ts';
import { makeListVersions } from './set-main.ts';

import type { Frame } from '@onart/contracts';

// frames.setMain and frames.versions over the fakes: card 1 is the user's, carries his marks, and has versions 2 and 3.

const MARKS = { vote: 'like', favorite: true, comment: 'keep' } as const;

/** Card 1 (`author` made its first frame, which is the main) with a version 2 and a trashed version 3. */
const card = (author: 'user' | 'agent:fern' = 'user') => {
  const world = setup([frame(1, { ...MARKS, author }), frame(4)]);
  world.repo.insert(frame(2, { cardId: idOf(1), author: 'agent:fern' }), { asMain: false });
  world.repo.insert(frame(3, { cardId: idOf(1), author }), { asMain: false });
  world.repo.update({
    ...world.repo.findById(idOf(3)),
    status: 'trashed',
    trashedFrom: { path: 'x.png' },
  } as Frame);
  return world;
};

describe('frames.setMain', () => {
  it('passes the main to a version with its marks, tells which version it replaced, and writes no journal row', async () => {
    const { setMainFrame, repo, bus, journal } = card();

    const next = await setMainFrame({ id: idOf(2) });

    expect(next).toMatchObject({ id: idOf(2), cardId: idOf(1), ...MARKS });
    expect(next).not.toHaveProperty('main');
    expect(repo.findById(idOf(1))).toMatchObject({ main: false, comment: null });
    expect(repo.findById(idOf(1))).not.toHaveProperty('vote');
    const event = bus.events.find((one) => one.type === 'frame.mainChanged');
    expect(event?.data).toMatchObject({
      cardId: idOf(1),
      projectId: next.projectId,
      main: { id: idOf(2), ...MARKS },
      previousId: idOf(1),
    });
    expect(journal.entries).toEqual([]);
  });

  it('changes nothing and says nothing for the version that is the main already', async () => {
    const { setMainFrame, bus } = card();

    expect(await setMainFrame({ id: idOf(1) })).toMatchObject({ id: idOf(1), ...MARKS });

    expect(bus.events).toEqual([]);
  });

  it('refuses an agent on a card that holds a row of the user’s, also after he made an agent’s version its main, and lets one on an agents’ card', async () => {
    const lead = card();
    await expect(lead.setMainFrame({ id: idOf(2), author: 'agent:fern' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'user-card', id: idOf(2), cardId: idOf(1) },
    });
    expect(lead.repo.findById(idOf(1))).toMatchObject(MARKS);
    expect(lead.bus.events).toEqual([]);

    await lead.setMainFrame({ id: idOf(2) });
    await expect(lead.setMainFrame({ id: idOf(1), author: 'agent:fern' })).rejects.toMatchObject({
      details: { reason: 'user-card' },
    });

    const agent = card('agent:fern');
    expect(await agent.setMainFrame({ id: idOf(2), author: 'agent:other' })).toMatchObject({
      id: idOf(2),
    });
  });

  it('shows only an active version of a frame that exists', async () => {
    const { setMainFrame } = card();

    await expect(setMainFrame({ id: idOf(3) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(setMainFrame({ id: idOf(9) })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('a mark or a place naming a version of a card', () => {
  it('acts on the card’s main, the one row that holds the marks', async () => {
    const { voteFrames, favoriteFrames, commentFrame, orderFrames, repo } = card();

    await voteFrames({ ids: [idOf(2)], vote: 'dislike' });
    await favoriteFrames({ ids: [idOf(2), idOf(3)], favorite: false });
    const commented = await commentFrame({ id: idOf(2), comment: 'again' });

    expect(commented).toMatchObject({ id: idOf(1), comment: 'again', vote: 'dislike' });
    expect(commented.favorite).not.toBe(true);
    for (const version of [2, 3]) {
      const row = repo.findById(idOf(version));
      expect(row).toMatchObject({ main: false, comment: null });
      expect(row).not.toHaveProperty('vote');
    }
    // the card stands at the end of the user's order, the place held by its main alone
    expect(repo.listOrder('prj_aaaaaaaaaa').map((place) => place.id)).toEqual([idOf(4), idOf(1)]);
    await orderFrames({ frameIds: [idOf(2)], to: 'first' });
    expect(repo.listOrder('prj_aaaaaaaaaa').map((place) => place.id)).toEqual([idOf(1), idOf(4)]);
    await orderFrames({ frameIds: [idOf(4)], after: idOf(2) });
    expect(repo.listOrder('prj_aaaaaaaaaa').map((place) => place.id)).toEqual([idOf(1), idOf(4)]);
  });
});

describe('frames.versions', () => {
  it('answers the card from any of its frames, oldest first, the trashed one too', async () => {
    const { repo } = card();
    const listVersions = makeListVersions({ frames: repo });

    for (const asked of [1, 2, 3]) {
      const { cardId, items } = await listVersions({ id: idOf(asked) });
      expect(cardId).toBe(idOf(1));
      expect(items.map((item) => item.id)).toEqual([1, 2, 3].map(idOf));
    }
    expect((await listVersions({ id: idOf(1) })).items.map((item) => item.main)).toEqual([
      undefined,
      false,
      false,
    ]);
    await expect(listVersions({ id: idOf(9) })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
