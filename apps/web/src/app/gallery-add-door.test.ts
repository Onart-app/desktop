import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, need, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';
import {
  addDoor,
  imports,
  openGallery,
  pick,
  picture,
  removeFileDialog,
  stubFileDialog,
} from './gallery-import-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
  stubFileDialog();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  removeFileDialog();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

const open = (frames: Frame[] = [], path?: (project: string) => string) =>
  openGallery(mounted, makeFakeGallery(), frames, path);

describe('the empty project', () => {
  it('the file dialog adds the picture to the project', async () => {
    const { gallery, root } = await open();
    await until(() => {
      expect(addDoor(root)).not.toBeNull();
    });
    click(need(root, '[data-add-door]'));
    pick([picture('cat.png')]);
    await until(() => {
      expect(imports(gallery)).toEqual([['cat.png']]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
  });
});

describe('the add door', () => {
  const frames = (): Frame[] => [fakeFrame(), fakeFrame()];

  it('gives way to the selection bar while frames are selected: one floating control at a time', async () => {
    const { root, gallery } = await open(frames());
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });
    await until(() => {
      expect(root.querySelector('.c-gallery-selection-bar')).not.toBeNull();
    });
    expect(root.querySelector('[data-add-door]')).toBeNull();

    press('Escape');
    await until(() => {
      expect(root.querySelector('[data-add-door]')).not.toBeNull();
    });
    expect(root.querySelector('.c-gallery-selection-bar')).toBeNull();
  });

  it('the file dialog adds the pictures to the project', async () => {
    const { gallery, root } = await open(frames());
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    click(need(root, '[data-add-door]'));
    pick([picture('a.jpg', 'image/jpeg'), picture('b.webp', 'image/webp')]);
    await until(() => {
      expect(imports(gallery)).toEqual([['a.jpg', 'b.webp']]);
    });
    expect(gallery.calls.import[0]).toMatchObject({ projectId: gallery.studio.projects[0]?.id });
  });
});
