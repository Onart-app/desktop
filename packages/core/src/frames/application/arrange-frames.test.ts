/** `frames.arrange` over the fakes: the way back to time order, and the exact undo of it. */
import { MAX_ARRANGED_FRAMES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { frame, idOf, OTHER, PROJECT, setup } from '../../testing/frame-actions-world.ts';
import { makeArrangeFrames } from './arrange-frames.ts';

const ids = (...numbers: number[]) => numbers.map(idOf);

/** The project's active frames in the order the gallery lists them. */
const listed = async (s: ReturnType<typeof setup>): Promise<string[]> =>
  (await s.list({ projectId: PROJECT.id, status: 'active' })).items.map((item) => item.id);

describe('arrangeFrames', () => {
  it('gives a hand-made order the time order back, and its undo brings the exact own order back', async () => {
    const s = setup([frame(1), frame(2), frame(3), frame(4), frame(5)]);
    await s.orderFrames({ frameIds: ids(2), to: 'last' });
    await s.orderFrames({ frameIds: ids(4), after: idOf(1) });
    const own = await listed(s);
    expect(own).not.toEqual(ids(5, 4, 3, 2, 1));

    const done = await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' });
    expect(await listed(s)).toEqual(ids(5, 4, 3, 2, 1));
    expect(done.was.length).toBeGreaterThan(0);

    await s.arrangeFrames({ projectId: PROJECT.id, order: done.was });
    expect(await listed(s)).toEqual(own);
    // and the redo of the undo
    await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' });
    expect(await listed(s)).toEqual(ids(5, 4, 3, 2, 1));
  });

  it('changes nothing and says nothing for a project already in time order', async () => {
    const s = setup([frame(1), frame(2)]);
    expect(await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' })).toEqual({ was: [] });
    expect(s.bus.events).toEqual([]);
  });

  it('announces frames.reordered once, and keeps a frame added since where it is on the undo', async () => {
    const s = setup([frame(1), frame(2), frame(3)]);
    await s.orderFrames({ frameIds: ids(3), to: 'last' });
    s.bus.events.length = 0;
    const done = await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' });
    expect(s.bus.events.map((event) => [event.type, event.data])).toEqual([
      ['frames.reordered', { projectId: PROJECT.id }],
    ]);
    s.repo.insert(frame(4));
    await s.arrangeFrames({ projectId: PROJECT.id, order: done.was });
    expect((await listed(s))[0]).toBe(idOf(4));
  });

  it('puts the rest back in their own order when a frame was trashed since, also around frames the time order left in place, and skips one that holds no place in the project', async () => {
    const s = setup([frame(1), frame(2), frame(3), frame(4), frame(5)]);
    await s.orderFrames({ frameIds: ids(1), to: 'first' });
    await s.orderFrames({ frameIds: ids(5), to: 'last' });
    expect(await listed(s)).toEqual(ids(1, 4, 3, 2, 5));
    const done = await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' });
    await s.trashFrames({ ids: ids(5) });
    await s.arrangeFrames({ projectId: PROJECT.id, order: done.was });
    expect(await listed(s)).toEqual(ids(1, 4, 3, 2));

    const other = setup([frame(1), frame(2, { projectId: OTHER.id })]);
    expect(await other.arrangeFrames({ projectId: PROJECT.id, order: ids(2) })).toEqual({
      was: [],
    });
  });

  it('refuses an unknown project', async () => {
    const s = setup([frame(1)]);
    await expect(
      s.arrangeFrames({ projectId: 'prj_missing0000', by: 'time' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('puts a card back under its new main when a version took over since', async () => {
    const s = setup([frame(1), frame(2), frame(3)]);
    s.repo.insert(frame(4, { cardId: idOf(1) }), { asMain: false });
    await s.orderFrames({ frameIds: ids(1), to: 'first' });
    const done = await s.arrangeFrames({ projectId: PROJECT.id, by: 'time' });
    await s.setMainFrame({ id: idOf(4) });
    await s.arrangeFrames({ projectId: PROJECT.id, order: done.was });
    expect(await listed(s)).toEqual(ids(4, 3, 2));
  });

  it('writes nothing for a project its answer could not carry', () => {
    const s = setup([frame(1)]);
    const places = Array.from({ length: MAX_ARRANGED_FRAMES + 1 }, (_, index) => ({
      id: idOf(index),
      position: index,
    }));
    let writes = 0;
    const arrange = makeArrangeFrames({
      frames: {
        listOrder: () => places,
        inTimeOrder: (held) => held.toReversed(),
        setPositions: () => {
          writes += 1;
        },
        findById: () => undefined,
        versionsOf: () => [],
      },
      projects: { findById: () => PROJECT },
      bus: s.bus,
    });
    expect(() => arrange({ projectId: PROJECT.id, by: 'time' })).toThrow(/cannot be put back/);
    expect(writes).toBe(0);
  });
});
