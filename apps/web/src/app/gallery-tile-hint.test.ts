import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetTooltipState, TOOLTIP_DELAY_MS } from '../shared/ui/index.ts';
import { until } from '../testing/until.ts';
import { turnFor } from '../testing/agent-feed.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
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
