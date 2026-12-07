import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import {
  click,
  mountGallery,
  need,
  stubScrollArea,
  tileOf,
  tilesOf,
  turnsOf,
} from './gallery-harness.ts';
import { menuRow, menuRows, rightClick } from './projects-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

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

/** Six frames in two requests of three, opened in the rows-by-request view. */
async function grouped() {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: 6 }, () => fakeFrame({ projectId: project }));
  gallery.turns = turnsOf(gallery.frames, 3);
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(6);
  });
  click(need(one.root, '[aria-label="Показати рядами"]'));
  await until(() => {
    expect(one.root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
  });
  return { gallery, ...one };
}

describe('a group’s head in the rows-by-request view', () => {
  it('selects the request when it is pressed', async () => {
    const { gallery, root, frames } = await grouped();

    click(need(root, '.c-gallery-group-head'));

    expect(new Set(frames.selected).size).toBe(3);
    expect(frames.selected.every((id) => gallery.frames.slice(0, 6).some((f) => f.id === id))).toBe(
      true,
    );
  });
});

describe('«Залишити лише цей»', () => {
  it('sends the other frames of the frame’s request to the trash in one call', async () => {
    const { gallery, root } = await grouped();
    const kept = gallery.at(0);

    rightClick(tileOf(root, kept));
    await until(() => {
      expect(menuRows()).toContain(w().common.keepOnly);
    });
    click(menuRow('Залишити лише цей'));

    await until(() => {
      expect(gallery.calls.trash).toHaveLength(1);
    });
    // the requests are the frames in threes
    const from = Math.floor(gallery.frames.findIndex((frame) => frame.id === kept.id) / 3) * 3;
    const mates = gallery.frames
      .slice(from, from + 3)
      .filter((frame) => frame.id !== kept.id)
      .map((frame) => frame.id);
    expect(gallery.calls.trash[0]?.toSorted()).toEqual(mates.toSorted());
  });
});
