import { describe, expect, it } from 'vitest';

import { moveGalleryWorld as setup, NEW, OLD, sidecar } from '../../testing/move-gallery-world.ts';

describe('gallery.room', () => {
  it('weighs what the move would copy, the trash included and the projects elsewhere left out, and tells the free room', async () => {
    const t = setup({ extra: { [`${OLD}\\_trash\\old.png`]: 'trashed' } });
    t.files.free = 5_000;

    // fern: two pictures and a sidecar, side: a reference, the shared trash: one picture; `away` lies elsewhere
    const weight =
      'png-a'.length + sidecar(`${OLD}\\fern\\t\\a.png`).length + 'png-b!'.length + 3 + 7;
    expect(await t.gallery.room({ to: NEW })).toEqual({ bytes: weight, free: 5_000 });
    expect(t.gallery.status().state).toBe('idle');
    expect(t.files.written).toEqual([]);
  });

  it('answers null for a figure it cannot tell: a pair the move refuses, a drive that does not answer', async () => {
    const t = setup();
    t.files.freeBytes = () => Promise.resolve(undefined);

    expect(await t.gallery.room({ to: NEW })).toEqual({
      bytes: expect.any(Number) as number,
      free: null,
    });
    // the new folder inside the gallery: the move would refuse the pair, so there is nothing to weigh
    expect(await t.gallery.room({ to: `${OLD}\\inside` })).toEqual({ bytes: null, free: null });
  });
});
