/** `frames.favorite` over the fakes: «Обране» is a mark apart from the vote, and never a pick. */
import { describe, expect, it } from 'vitest';

import { frame, idOf, setup } from '../../testing/frame-actions-world.ts';

describe('favoriteFrames', () => {
  it('puts frames in «Обране» apart from the vote: no journal line, one frame.updated, found by the favorite filter', async () => {
    const s = setup([frame(1, { vote: 'dislike' }), frame(2), frame(3, { favorite: true })]);
    const done = await s.favoriteFrames({ ids: [idOf(1), idOf(2), idOf(3)], favorite: true });
    expect(done.items.map((item) => item.favorite)).toEqual([true, true, true]);
    expect(s.repo.findById(idOf(1))?.vote).toBe('dislike');
    expect(s.journal.entries).toEqual([]);
    expect(s.bus.events.map((event) => [event.type, event.data])).toEqual([
      ['frame.updated', expect.objectContaining({ ids: [idOf(1), idOf(2)] })],
    ]);
    expect((await s.list({ favorite: true })).items.map((item) => item.id).toSorted()).toEqual([
      idOf(1),
      idOf(2),
      idOf(3),
    ]);
  });

  it('takes frames out again, leaving one that is not in it alone', async () => {
    const s = setup([frame(1, { favorite: true, vote: 'like' }), frame(2)]);
    await s.favoriteFrames({ ids: [idOf(1), idOf(2)], favorite: false });
    expect(s.repo.findById(idOf(1))?.favorite).toBeUndefined();
    expect(s.repo.findById(idOf(1))?.vote).toBe('like');
    expect(s.bus.events.map((event) => event.data)).toEqual([
      expect.objectContaining({ ids: [idOf(1)] }),
    ]);
    expect((await s.list({ favorite: true })).items).toEqual([]);
  });

  it('fails with NOT_FOUND before changing anything when one id is unknown', async () => {
    const s = setup([frame(1)]);
    await expect(
      s.favoriteFrames({ ids: [idOf(1), idOf(9)], favorite: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(s.repo.findById(idOf(1))?.favorite).toBeUndefined();
    expect(s.bus.events).toEqual([]);
  });
});
