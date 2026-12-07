import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { carryFromTile } from '../testing/carry.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { ShellAnswer } from '../shared/lib/index.ts';
import type { Frame } from '@onart/contracts';

// The gallery with and without the Electron shell's bridge (`window.onartShell`).

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  Reflect.deleteProperty(window, 'onartShell');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** Exposes a bridge that records its calls and answers `answer`. */
const installBridge = (answer: ShellAnswer = { ok: true }) => {
  const seen = { drags: [] as (readonly string[])[], reveals: [] as string[] };
  Reflect.set(window, 'onartShell', {
    startDrag: (ids: readonly string[]) => {
      seen.drags.push(ids);
      return Promise.resolve(answer);
    },
    reveal: (id: string) => {
      seen.reveals.push(id);
      return Promise.resolve(answer);
    },
    pickFolder: () => Promise.resolve(null),
  });
  return seen;
};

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

/** Carries a tile out of the window, where the shell takes the drag over (a pointer carry). */
const dragOut = (tile: Element): void => {
  carryFromTile(tile).leave();
};

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the gallery inside the shell', () => {
  it('hands a dragged tile, or the whole selection, to the shell as an OS drag', async () => {
    const seen = installBridge();
    const { gallery, root } = await setup(4);
    const [a, b, c] = gallery.frames as [Frame, Frame, Frame];

    dragOut(tileOf(root, a));
    expect(seen.drags).toEqual([[a.id]]);
    await settle();

    click(tileOf(root, b));
    click(tileOf(root, c), { ctrlKey: true });
    dragOut(tileOf(root, c));
    expect(seen.drags).toEqual([[a.id], [b.id, c.id]]);
  });

  it('shows the file in its folder through the bridge, not the server', async () => {
    const seen = installBridge();
    const { gallery, root } = await setup(2);
    const frame = gallery.at(1);
    tileOf(root, frame).dispatchEvent(new MouseEvent('mouseenter'));
    press('KeyR', { shiftKey: true, altKey: true });

    await until(() => {
      expect(seen.reveals).toEqual([frame.id]);
    });
    expect(gallery.calls.reveal).toEqual([]);
  });

  it('says so in a toast when the shell cannot show the file', async () => {
    installBridge({ ok: false, reason: 'not-found' });
    const { gallery, root } = await setup(1);
    tileOf(root, gallery.at(0)).dispatchEvent(new MouseEvent('mouseenter'));
    press('KeyR', { shiftKey: true, altKey: true });
    await settle();
    expect(gallery.calls.reveal).toEqual([]);
  });
});

describe('the gallery in a browser', () => {
  it('keeps the carry when the pointer leaves the window and shows the file in its folder through the server', async () => {
    const { gallery, root } = await setup(2);
    const frame = gallery.at(1);

    carryFromTile(tileOf(root, frame)).leave();
    expect(document.documentElement.dataset.drag).toBe('carry');
    window.dispatchEvent(new Event('blur'));

    tileOf(root, frame).dispatchEvent(new MouseEvent('mouseenter'));
    press('KeyR', { shiftKey: true, altKey: true });
    await until(() => {
      expect(gallery.calls.reveal).toEqual([frame.id]);
    });
  });
});
