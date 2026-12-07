import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { mountGallery, need, press, stubScrollArea, tilesOf } from './gallery-harness.ts';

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

/** Nine 4:3 frames in a 1000 px gallery: four tiles to a row at 200 px (the slider is a target), three from 214, two from 308, one from 561 (up to the 720 end). */
const setup = async () => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: 9 }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(9);
  });
  /** The row height the slider holds. */
  const rowHeight = (): number => Number(need(one.root, '.c-slider').getAttribute('aria-valuenow'));
  return { ...one, rowHeight };
};

describe('the gallery’s + and − keys (the toolbar keeps its slider only)', () => {
  it('step to the next height that lays the rows out differently, and a key at the end does nothing', async () => {
    const { rowHeight } = await setup();
    expect(rowHeight()).toBe(200);
    // 224 is three to a row where 200 is four
    press('Equal');
    await until(() => {
      expect(rowHeight()).toBe(224);
    });
    // and on to 312, where two fill the row, then to 568, where one does; from there up to the end nothing changes
    press('Equal');
    await until(() => {
      expect(rowHeight()).toBe(312);
    });
    press('Equal');
    await until(() => {
      expect(rowHeight()).toBe(568);
    });
    press('Equal');
    expect(rowHeight()).toBe(568);
    press('Minus');
    await until(() => {
      expect(rowHeight()).toBeLessThan(568);
    });
  });
});
