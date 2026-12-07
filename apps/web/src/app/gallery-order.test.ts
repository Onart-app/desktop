import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';

// The user's own order of frames: «На початок» / «У кінець» on Ctrl+] / Ctrl+[ for one or several frames, and the
// event that follows a reorder (from here, the CLI or an agent) reading the pages again.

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

const setup = async (
  path: (project: string) => string,
  make: (i: number) => Record<string, unknown> = () => ({}),
) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: 4 }, (_, i) =>
    fakeFrame({ projectId: project, ...make(i) }),
  );
  const one = await mountGallery(gallery.studio, path(project));
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(4);
  });
  return { gallery, ...one };
};

/** The ids of the tiles in the order the gallery draws them. */
const drawn = (root: ParentNode): string[] =>
  tilesOf(root).map((tile) => tile.dataset.tileKey?.split(':').at(-1) ?? '');

describe('«На початок» and «У кінець»', () => {
  it('put the selected frames first on Ctrl+] and the hovered one last on Ctrl+[, and the gallery follows the event', async () => {
    const { gallery, root, frames } = await setup((project) => `/p/${project}`);
    const [a, b, c, d] = gallery.frames as [Frame, Frame, Frame, Frame];
    click(tileOf(root, c));
    click(tileOf(root, d), { ctrlKey: true });
    expect(frames.selected).toHaveLength(2);

    press('BracketRight', { ctrlKey: true });
    await until(() => {
      expect(gallery.calls.order).toEqual([{ frameIds: [c.id, d.id], to: 'first' }]);
      expect(drawn(root)).toEqual([c.id, d.id, a.id, b.id]);
    });

    frames.clear();
    tileOf(root, c).dispatchEvent(new MouseEvent('mouseenter'));
    press('BracketLeft', { ctrlKey: true });
    await until(() => {
      expect(gallery.calls.order.at(-1)).toEqual({ frameIds: [c.id], to: 'last' });
      expect(drawn(root)).toEqual([d.id, a.id, b.id, c.id]);
    });
  });
});

describe('the order keys and their toast', () => {
  it('act on the selection while a tile slides under a still pointer, and «Скасувати» puts the frames back', async () => {
    const { gallery, root, frames } = await setup((project) => `/p/${project}`);
    const [a, b, c] = gallery.frames as [Frame, Frame, Frame, Frame];
    click(tileOf(root, c));
    expect(frames.selected).toEqual([c.id]);
    // a tile outside the selection is under the pointer: the key still moves the selected frame
    tileOf(root, b).dispatchEvent(new MouseEvent('mouseenter'));

    press('BracketRight', { ctrlKey: true });
    await until(() => {
      expect(gallery.calls.order).toEqual([{ frameIds: [c.id], to: 'first' }]);
      expect(toasts.map((one) => one.text)).toEqual([w().web.shared.ui.toast.orderChanged]);
    });

    void toasts[0]?.undo?.();
    await until(() => {
      expect(gallery.calls.order.at(-1)).toEqual({ frameIds: [c.id], after: b.id });
      expect(drawn(root)).toEqual([a.id, b.id, c.id, gallery.frames[3]?.id ?? '']);
    });
  });

  it('send nothing and say nothing when the frames stand at that end already', async () => {
    const { gallery, root } = await setup((project) => `/p/${project}`);
    click(tileOf(root, gallery.at(0)));

    press('BracketRight', { ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gallery.calls.order).toEqual([]);
    expect(toasts).toHaveLength(0);
  });
});
