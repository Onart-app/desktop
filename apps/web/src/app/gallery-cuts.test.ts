import { w } from '../shared/i18n/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';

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
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A gallery whose project holds these frames (made with the project’s id), opened on it. */
async function open(make: (project: string) => Frame[]) {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = make(project);
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  return one;
}

const voteChips = (root: ParentNode): string[] =>
  [...root.querySelectorAll('.c-gallery-toolbar__filter .c-segmented__count')].map(
    (count) => count.textContent,
  );

describe('the vote filter’s chips', () => {
  it('carry the frames each holds', async () => {
    const { root } = await open((project) => [
      fakeFrame({ projectId: project, vote: 'like' }),
      fakeFrame({ projectId: project, vote: 'like' }),
      fakeFrame({ projectId: project, vote: 'dislike' }),
      fakeFrame({ projectId: project }),
    ]);
    await until(() => {
      expect(voteChips(root)).toEqual(['1', '2', '1']);
    });
  });

  it('follow a vote on the event, and never ask for a page of the frames without a vote', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project }), fakeFrame({ projectId: project })];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(voteChips(one.root)).toEqual(['2', '0', '0']);
    });
    const tile = tilesOf(one.root)[0];
    tile?.dispatchEvent(new MouseEvent('mouseenter'));
    const like = tile?.querySelector<HTMLElement>('[aria-label="Подобається"]');
    if (like === null || like === undefined) {
      throw new Error('no like on the tile');
    }
    click(like);
    await until(() => {
      expect(voteChips(one.root)).toEqual(['1', '1', '0']);
    });
    expect(gallery.calls.framesList.some((call) => call.vote === 'unvoted')).toBe(false);
  });
});

describe('an empty view with a cut in force', () => {
  const showAll = (root: ParentNode): HTMLElement | undefined =>
    [...root.querySelectorAll<HTMLElement>('.c-empty-state button')].find(
      (button) => button.textContent.trim() === w().common.showAll,
    );
  const needShowAll = (root: ParentNode): HTMLElement => {
    const found = showAll(root);
    if (found === undefined) {
      throw new Error('no «Показати всі»');
    }
    return found;
  };

  it('offers «Показати всі», which takes the cut away and shows the frames', async () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ filter: 'like' }));
    const { root } = await open((project) => [fakeFrame({ projectId: project })]);
    await until(() => {
      expect(showAll(root)).toBeDefined();
    });
    click(needShowAll(root));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    expect(showAll(root)).toBeUndefined();
  });
});
