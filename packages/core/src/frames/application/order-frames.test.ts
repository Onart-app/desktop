/** `frames.order` over the fakes: the project's own order, and where new and restored frames land. */
import { describe, expect, it } from 'vitest';

import { frame, idOf, OTHER, PROJECT, setup } from '../../testing/frame-actions-world.ts';

const ids = (...numbers: number[]) => numbers.map(idOf);

/** The project's active frames in the order the gallery lists them. */
const listed = async (s: ReturnType<typeof setup>): Promise<string[]> =>
  (await s.list({ projectId: PROJECT.id, status: 'active' })).items.map((item) => item.id);

describe('orderFrames', () => {
  it('starts as the time order, newest first, and puts a block first or last keeping its inner order', async () => {
    const s = setup([frame(1), frame(2), frame(3), frame(4)]);
    expect(await listed(s)).toEqual(ids(4, 3, 2, 1));

    await s.orderFrames({ frameIds: ids(1, 3), to: 'first' });
    expect(await listed(s)).toEqual(ids(3, 1, 4, 2));

    await s.orderFrames({ frameIds: ids(4, 3), to: 'last' });
    expect(await listed(s)).toEqual(ids(1, 2, 3, 4));
  });

  it('places a block before or after an anchor and answers the frames in request order', async () => {
    const s = setup([frame(1), frame(2), frame(3), frame(4)]);
    const done = await s.orderFrames({ frameIds: ids(1, 2), after: idOf(4) });
    expect(done.items.map((item) => item.id)).toEqual(ids(1, 2));
    expect(await listed(s)).toEqual(ids(4, 2, 1, 3));
    await s.orderFrames({ frameIds: [idOf(3)], before: idOf(2) });
    expect(await listed(s)).toEqual(ids(4, 3, 2, 1));
  });

  it('announces frames.reordered once for a change, and nothing for a block already there', async () => {
    const s = setup([frame(1), frame(2)]);
    await s.orderFrames({ frameIds: [idOf(2)], to: 'first' });
    expect(s.bus.events).toEqual([]);
    await s.orderFrames({ frameIds: [idOf(1)], to: 'first' });
    expect(s.bus.events.map((event) => [event.type, event.data])).toEqual([
      ['frames.reordered', { projectId: PROJECT.id }],
    ]);
  });

  it('refuses frames of two projects with CONFLICT mixed-projects, and an anchor of another project', async () => {
    const s = setup([frame(1), frame(2, { projectId: OTHER.id }), frame(3)]);
    await expect(s.orderFrames({ frameIds: ids(1, 2), to: 'first' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'mixed-projects' },
    });
    await expect(s.orderFrames({ frameIds: [idOf(1)], before: idOf(2) })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'mixed-projects' },
    });
    expect(await listed(s)).toEqual(ids(3, 1));
  });

  it('refuses an unknown id, a trashed frame and an anchor inside the block, writing nothing', async () => {
    const s = setup([frame(1), frame(2, { status: 'trashed' }), frame(3)]);
    await expect(s.orderFrames({ frameIds: [idOf(9)], to: 'first' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.orderFrames({ frameIds: [idOf(1)], after: idOf(9) })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.orderFrames({ frameIds: ids(1, 2), to: 'first' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.orderFrames({ frameIds: ids(1, 3), before: idOf(3) })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(await listed(s)).toEqual(ids(3, 1));
    expect(s.bus.events).toEqual([]);
  });

  it('gives a restored frame back the place it had, whoever asks and in whatever order', async () => {
    const s = setup([frame(1), frame(2), frame(3), frame(4)]);
    await s.orderFrames({ frameIds: [idOf(1)], to: 'first' });
    // active order now: 1, 4, 3, 2
    await s.trashFrames({ ids: ids(2, 4) });
    expect(await listed(s)).toEqual(ids(1, 3));

    await s.restoreFrames({ ids: ids(2, 4) });

    expect(await listed(s)).toEqual(ids(1, 4, 3, 2));
  });
});
