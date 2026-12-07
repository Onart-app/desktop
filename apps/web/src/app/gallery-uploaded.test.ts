import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until } from '../testing/until.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { fakeImported, makeFakeGallery } from '../testing/fake-gallery.ts';
import { stubScrollArea, tilesOf } from './gallery-harness.ts';
import { openGallery, removeFileDialog, stubFileDialog } from './gallery-import-harness.ts';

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

const open = (frames: Frame[] = []) => openGallery(mounted, makeFakeGallery(), frames);

describe('an uploaded picture', () => {
  it('does nothing on D: «Деталізувати» needs a request it has not', async () => {
    const { gallery, root, frames, intents } = await open([fakeImported()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    frames.select([gallery.at(0).id]);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyD', key: 'KeyD', bubbles: true }),
    );

    expect(intents).toEqual([]);
    expect(toasts).toEqual([]);
    expect(gallery.calls.submit).toEqual([]);
  });
});
