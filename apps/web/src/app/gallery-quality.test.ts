import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, fakeId, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { mountGallery, stubScrollArea, tilesOf } from './gallery-harness.ts';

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

describe('the sizes of a gallery’s tiles', () => {
  it('stand in each tile’s marks chip in whole 1024s («1K», «2K») and as W×H digits for any other size, a cutout’s mark is its icon then its size, and no quality chip is drawn', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const shapes = [
      [1024, 1024],
      [1024, 1536],
      [2048, 2048],
      [2048, 1024],
    ] as const;
    const cutout = fakeFrame({
      projectId: project,
      width: 1024,
      height: 1536,
      mode: 'cutout',
      parentId: fakeId('frm', 99),
    });
    gallery.frames = [
      ...shapes.map(([width, height]) => fakeFrame({ projectId: project, width, height })),
      cutout,
    ];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(shapes.length + 1);
    });
    const texts = (id: string): (string | null)[] =>
      [...one.root.querySelectorAll(`[data-testid="${id}"]`)].map((node) => node.textContent);
    expect(texts('tile-size').toSorted()).toEqual(['1024×1536', '1024×1536', '1K', '2K', '2K×1K']);
    // the cutout's mark: its icon, then its long side (the icon is the only mark that has an svg beside its text)
    expect(texts('tile-cutout')).toEqual(['1536']);
    expect(one.root.querySelectorAll('[data-testid="tile-quality"]')).toHaveLength(0);
  });
});
