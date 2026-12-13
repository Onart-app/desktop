import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetTooltipState, TOOLTIP_DELAY_MS } from '../shared/ui/index.ts';
import { until } from '../testing/until.ts';
import { turnFor } from '../testing/agent-feed.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { versionsAsked } from '../testing/fake-gallery-cards.ts';
import { mountGallery, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  resetTooltipState();
  stubScrollArea();
  localStorage.setItem('onart.gallery', JSON.stringify({ grouped: true }));
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const over = (tile: HTMLElement, type: 'mouseenter' | 'mouseleave'): void => {
  tile.dispatchEvent(new MouseEvent(type));
};

describe('a tile’s hint', () => {
  /** A grouped gallery of two frames (summaries: nothing in the cache holds the whole frames), mounted on real timers. */
  async function twoTiles() {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project }), fakeFrame({ projectId: project })];
    gallery.turns = [turnFor(gallery.frames)];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(2);
    });
    const [first, second] = tilesOf(one.root);
    if (first === undefined || second === undefined) {
      throw new Error('no tiles');
    }
    return { gallery, one, first, second };
  }

  it('asks the studio for a frame once, only when the pointer has settled on its tile', async () => {
    const { gallery, first } = await twoTiles();
    expect(gallery.calls.framesGet).toEqual([]);
    vi.useFakeTimers();
    // the clock starts at zero: past the tooltip's «warm» window, so its delay is the full one
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    over(first, 'mouseenter');
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS - 1);
    expect(gallery.calls.framesGet).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await until(() => {
      expect(gallery.calls.framesGet).toHaveLength(1);
    });
    over(first, 'mouseleave');
    over(first, 'mouseenter');
    expect(gallery.calls.framesGet).toEqual([first.dataset.tileKey?.split(':').at(-1)]);
  });

  it('asks for the history of the hovered frame’s card alone, once, and none for a frame nothing was done to', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const base = fakeFrame({ projectId: project, main: false });
    const version = fakeFrame({
      projectId: project,
      cardId: base.id,
      parentId: base.id,
      mode: 'cutout',
    });
    const plain = fakeFrame({ projectId: project });
    gallery.frames = [base, version, plain];
    gallery.turns = [turnFor(gallery.frames)];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(3);
    });
    const tileOf = (id: string): HTMLElement => {
      const found = tilesOf(one.root).find((tile) => tile.dataset.tileKey?.endsWith(id) === true);
      if (found === undefined) {
        throw new Error('no tile');
      }
      return found;
    };
    const rest = async (tile: HTMLElement): Promise<void> => {
      vi.useFakeTimers();
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
      over(tile, 'mouseenter');
      await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS);
      vi.useRealTimers();
    };

    await rest(tileOf(version.id));
    await until(() => {
      expect(versionsAsked(gallery)).toEqual([version.id]);
    });
    over(tileOf(version.id), 'mouseleave');
    await rest(tileOf(version.id));
    over(tileOf(version.id), 'mouseleave');
    await rest(tileOf(plain.id));
    await until(() => {
      expect(gallery.calls.framesGet).toContain(plain.id);
    });
    expect(versionsAsked(gallery)).toEqual([version.id]);
  });

  it('asks for nothing while the pointer sweeps across tiles', async () => {
    const { gallery, first, second } = await twoTiles();
    vi.useFakeTimers();
    // the clock starts at zero: past the tooltip's «warm» window, so its delay is the full one
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    over(first, 'mouseenter');
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS / 2);
    over(first, 'mouseleave');
    over(second, 'mouseenter');
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS / 2);
    over(second, 'mouseleave');
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS * 2);
    expect(gallery.calls.framesGet).toEqual([]);
  });
});
