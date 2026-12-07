import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import {
  click,
  mountGallery,
  need,
  press,
  scrollTo,
  stubScrollArea,
  tileOf,
  tilesOf,
} from './gallery-harness.ts';

import type { FakeGallery } from '../testing/fake-gallery.ts';
import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';
import { until } from '../testing/until.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** A gallery with `count` frames of the first project, newest first. */
const withFrames = (count: number, make: (i: number) => Record<string, unknown> = () => ({})) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, (_, i) =>
    fakeFrame({ projectId: project, ...make(i) }),
  );
  return { gallery, project };
};

const open = async (gallery: FakeGallery, path: string): Promise<MountedGallery> => {
  const one = await mountGallery(gallery.studio, path);
  mounted.push(one);
  return one;
};

/** The calls the gallery itself made to `frames.list` (the project panel's counts and others ask too). */
const pageCalls = (gallery: FakeGallery) =>
  gallery.calls.framesList.filter((call) => call.limit === 100);

describe('the gallery', () => {
  it('keeps only the rows near the view in the DOM and loads the next page by cursor', async () => {
    const { gallery, project } = withFrames(260);
    const { root } = await open(gallery, `/p/${project}`);

    await until(() => {
      expect(tilesOf(root).length).toBeGreaterThan(0);
    });
    expect(tilesOf(root).length).toBeLessThan(40);
    expect(pageCalls(gallery)).toHaveLength(1);

    scrollTo(root, 4200);
    await until(() => {
      expect(pageCalls(gallery)).toHaveLength(2);
    });
    expect(pageCalls(gallery)[1]?.cursor).toBe('100');
  });

  it('says so and offers a retry when the frames cannot be loaded', async () => {
    const { gallery, project } = withFrames(2);
    const frames = gallery.studio.client.frames as unknown as {
      list: (input: unknown) => Promise<unknown>;
    };
    const list = frames.list.bind(frames);
    let fail = true;
    frames.list = (input) => (fail ? Promise.reject(new Error('down')) : list(input));
    const { root } = await open(gallery, `/p/${project}`);

    // the query retries once after a second before it gives up
    await until(() => {
      expect(root.querySelector('.c-empty-state')?.textContent).toContain(w().common.couldNotLoad);
    });
    fail = false;
    click(need(root, '[aria-label="Спробувати знову"]'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
  });

  it('lists the favourites of every project under «Обране», and an event that adds one brings it in', async () => {
    const { gallery } = withFrames(3, (i) => ({ favorite: i < 2 }));
    const { root } = await open(gallery, '/favorites');

    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    expect(pageCalls(gallery)[0]).toEqual({
      favorite: true,
      workspaceId: MAIN_WORKSPACE_ID,
      limit: 100,
    });

    // an agent (`onart frames favorite`) puts the third frame in: the event brings it to the list
    const third = gallery.at(2);
    gallery.frames = gallery.frames.map((f) => (f.id === third.id ? { ...f, favorite: true } : f));
    gallery.studio.emit({
      id: 77,
      type: 'frame.updated',
      at: '2026-10-29T10:00:00.000Z',
      data: { ids: [third.id] },
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
  });

  it('takes frames out of «Обране» with a toast, and «Скасувати» puts the stars back', async () => {
    const { gallery } = withFrames(3, () => ({ favorite: true }));
    const { root } = await open(gallery, '/favorites');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
    press('KeyA', { ctrlKey: true });
    press('KeyF');

    await until(() => {
      expect(tilesOf(root)).toHaveLength(0);
    });
    expect(gallery.calls.favorite.at(-1)?.favorite).toBe(false);
    expect(document.body.textContent).toContain(w().web.features.frameActions.unfavoritedCount(3));
    // an empty «Обране» names the way in
    expect(root.querySelector('.c-empty-state')?.textContent).toContain(
      w().web.features.frameActions.rows.favoriteOn,
    );

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.favorite.at(-1)?.favorite).toBe(true);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
  });

  it('toggles the three vote buckets from the default, never the last, and remembers the filter', async () => {
    const { gallery, project } = withFrames(4, (i) => ({
      vote: i === 1 ? 'like' : i === 2 ? 'dislike' : undefined,
    }));
    const { root } = await open(gallery, `/p/${project}`);
    // a fresh view lights «Без оцінки» and «Вподобані»: the disliked frame is hidden
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
    expect(pageCalls(gallery).at(-1)).toEqual({
      projectId: project,
      vote: 'not-dislike',
      limit: 100,
    });

    // a press on an unlit bucket lights it: every frame
    click(need(root, '[aria-label="Дизлайкнуті"]'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(4);
    });

    // a press on a lit one puts out that one alone
    click(need(root, '[aria-label="Вподобані"]'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
    expect(pageCalls(gallery).at(-1)).toEqual({ projectId: project, vote: 'not-like', limit: 100 });
    await until(() => {
      expect(JSON.parse(localStorage.getItem('onart.gallery') ?? '{}')).toMatchObject({
        filter: 'not-like',
      });
    });

    click(need(root, '[aria-label="Без оцінки"]'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    expect(pageCalls(gallery).at(-1)).toEqual({ projectId: project, vote: 'dislike', limit: 100 });

    // the last lit bucket stays
    click(need(root, '[aria-label="Дизлайкнуті"]'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
  });
});

describe('selection', () => {
  const setup = async (count = 8) => {
    const { gallery, project } = withFrames(count);
    const one = await open(gallery, `/p/${project}`);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(count);
    });
    return { gallery, ...one };
  };
  it('selects one frame on a click, toggles with Ctrl and takes a range with Shift', async () => {
    const { gallery, root, frames } = await setup();
    const f = gallery.frames as [Frame, Frame, Frame, Frame, Frame, Frame];

    click(tileOf(root, f[1]));
    await until(() => {
      expect(frames.selected).toEqual([f[1].id]);
    });
    click(tileOf(root, f[3]), { ctrlKey: true });
    await until(() => {
      expect(frames.selected).toEqual([f[1].id, f[3].id]);
    });
    click(tileOf(root, f[5]), { shiftKey: true });
    // the anchor is the last Ctrl-clicked frame (3): the run 3..5
    await until(() => {
      expect(frames.selected).toEqual([f[3].id, f[4].id, f[5].id]);
    });
    click(tileOf(root, f[4]), { ctrlKey: true });
    await until(() => {
      expect(frames.selected).toEqual([f[3].id, f[5].id]);
    });
  });

  it('the selection bar’s icons act on the selection, and «Зняти виділення» clears it', async () => {
    const { gallery, root, frames } = await setup();
    const [first, , third] = gallery.frames as [Frame, Frame, Frame];
    click(tileOf(root, first));
    click(tileOf(root, third), { ctrlKey: true });

    await until(() => {
      expect(frames.selected).toHaveLength(2);
    });
    click(need(root, '.c-gallery-selection-bar [aria-label="Подобається"]'));
    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [first.id, third.id], vote: 'like' }]);
    });
    click(need(root, '.c-gallery-selection-bar [aria-label="Зняти виділення"]'));
    await until(() => {
      expect(frames.selected).toHaveLength(0);
    });
  });

  it('moves the selection with the arrow keys', async () => {
    const { gallery, root, frames } = await setup();
    click(tileOf(root, gallery.at(0)));
    press('ArrowRight');
    await until(() => {
      expect(frames.selected).toEqual([gallery.frames[1]?.id]);
    });
    await until(() => {
      expect(document.activeElement).toBe(tileOf(root, gallery.at(1)));
    });
    press('ArrowLeft', {}, document.activeElement ?? window);
    await until(() => {
      expect(frames.selected).toEqual([gallery.frames[0]?.id]);
    });
  });
});
