import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import {
  click,
  mountGallery,
  need,
  stubScrollArea,
  tileOf,
  tilesOf,
  turnsOf,
} from './gallery-harness.ts';

import type { FakeGallery } from '../testing/fake-gallery.ts';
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
  vi.restoreAllMocks();
  localStorage.clear();
});

const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };
const both = { ctrlKey: true, shiftKey: true };

/** A gallery of `count` frames, opened on its project; resolves once every tile is drawn. */
const setup = async (count: number) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, ...one };
};

/** The ids the store holds as selected, as positions in the gallery's frames. */
const chosen = (gallery: FakeGallery, ids: readonly string[]): number[] =>
  ids.map((id) => gallery.frames.findIndex((frame) => frame.id === id));

describe('Ctrl+Shift+click in the gallery', () => {
  it('adds the run from the last Ctrl-clicked frame to the one clicked, keeping the first range', async () => {
    const { gallery, root, frames } = await setup(8);
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(2)), shift);
    expect(chosen(gallery, frames.selected)).toEqual([0, 1, 2]);

    click(tileOf(root, gallery.at(4)), ctrl);
    click(tileOf(root, gallery.at(6)), both);

    expect(chosen(gallery, frames.selected)).toEqual([0, 1, 2, 4, 5, 6]);
  });

  it('works across the groups of the rows-by-request view', async () => {
    const { gallery, root, frames } = await setup(6);
    gallery.turns = turnsOf(gallery.frames, 3);
    click(need(root, '[aria-label="Показати рядами"]'));
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
    });

    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), shift);
    click(tileOf(root, gallery.at(3)), ctrl);
    click(tileOf(root, gallery.at(5)), both);

    // the run follows the order the groups draw the frames in, so compare the set
    expect(chosen(gallery, frames.selected).toSorted()).toEqual([0, 1, 3, 4, 5]);
  });
});
