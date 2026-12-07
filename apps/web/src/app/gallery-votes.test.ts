import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, fakeJob, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, need, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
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

/** A gallery of three frames of the first project, the second one liked, opened on that project. */
const setup = async () => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = [0, 1, 2].map((i) =>
    fakeFrame({ projectId: project, ...(i === 1 ? { vote: 'like' } : {}) }),
  );
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(3);
  });
  return { gallery, project, ...one };
};

describe('the dislike', () => {
  it('hides the frame from «Без дизлайкнутих» at once with a toast, and «Скасувати» gives back the vote it had', async () => {
    const { gallery, root } = await setup();
    // a fresh view lights the unvoted and the liked: everything but the disliked
    const liked = gallery.at(1);
    const tile = tileOf(root, liked);
    tile.dispatchEvent(new MouseEvent('mouseenter'));
    click(need(tile, '[aria-label="Не подобається"]'));

    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [liked.id], vote: 'dislike' }]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    expect(document.body.textContent).toContain(
      w().web.features.frameActions.hidden(w().web.shared.lib.plural.framesWord(1)),
    );

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.vote.at(-1)).toEqual({ ids: [liked.id], vote: 'like' });
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
  });

  it('shows the disliked frames under «Дизлайкнуті», where the same button takes the vote off', async () => {
    const { gallery, root } = await setup();
    const hidden = gallery.at(0);
    await gallery.studio.client.frames.vote({ ids: [hidden.id], vote: 'dislike' });

    // from the default, the disliked lights and the other two go out
    for (const [label, count] of [
      ['Дизлайкнуті', 3],
      ['Без оцінки', 2],
      ['Вподобані', 1],
    ] as const) {
      click(need(root, `[aria-label="${label}"]`));
      await until(() => {
        expect(tilesOf(root)).toHaveLength(count);
      });
    }
    const tile = tileOf(root, hidden);
    click(need(tile, '[aria-label="Не подобається"]'));
    await until(() => {
      expect(gallery.calls.vote.at(-1)).toEqual({ ids: [hidden.id], vote: null });
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(0);
    });
  });

  it('goes back to the default view when the user sends a request, so its new work is not hidden by the filter', async () => {
    const { gallery, project, root } = await setup();
    click(need(root, '[aria-label="Без оцінки"]'));
    await until(() => {
      expect(gallery.calls.framesList.at(-1)).toMatchObject({ vote: 'like' });
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const job = fakeJob({ projectId: project });
    gallery.jobs = [job];
    gallery.updateJob(job);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(4);
    });
  });
});
