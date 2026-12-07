import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { LONG_PRESS_MS } from '../shared/lib/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { mountGallery, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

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

const rows = (): string[] =>
  [...document.querySelectorAll('.c-menu__label')].map((label) => label.textContent.trim());
describe('selecting with a finger', () => {
  const finger = (tile: Element): void => {
    tile.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 }),
    );
  };
  const tap = (tile: Element): void => {
    finger(tile);
    tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };
  const count = (): string | undefined =>
    document.querySelector('.c-gallery-selection-bar__count')?.textContent.trim();

  const onPhone = (): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('hover: none'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  };
  const mountThree = async (): Promise<{
    one: MountedGallery;
    tiles: [HTMLElement, HTMLElement, HTMLElement];
  }> => {
    onPhone();
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [1, 2, 3].map(() => fakeFrame({ projectId: project }));
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(3);
    });
    const tiles: [HTMLElement, HTMLElement, HTMLElement] = [
      tileOf(one.root, gallery.at(0)),
      tileOf(one.root, gallery.at(1)),
      tileOf(one.root, gallery.at(2)),
    ];
    return { one, tiles };
  };
  const hold = (tile: Element): void => {
    finger(tile);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };
  const more = (tile: Element): void => {
    tile
      .querySelector('[data-testid="tile-more"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };

  it('selects on a long press, adds and removes on taps, and opens no menu', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('hover: none'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project }), fakeFrame({ projectId: project })];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(2);
    });
    const first = tileOf(one.root, gallery.at(0));
    const second = tileOf(one.root, gallery.at(1));
    vi.useFakeTimers();
    try {
      finger(first);
      await until(() => {
        expect(count()).toBe(w().web.widgets.cGallery.selection.count(1));
      });
      first.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      tap(second);
      await until(() => {
        expect(count()).toBe(w().web.widgets.cGallery.selection.count(2));
      });
      tap(first);
      tap(second);
      await until(() => {
        expect(count()).toBeUndefined();
      });
      expect(rows()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a frame with a tap and leaves nothing selected (no ring after «Назад»)', async () => {
    const { one, tiles } = await mountThree();
    vi.useFakeTimers();
    try {
      tap(tiles[0]);
      await until(() => {
        expect(one.intents).toEqual([expect.objectContaining({ kind: 'open' })]);
      });
      expect(one.frames.selected).toEqual([]);
      expect(count()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the selection when «⋯» is tapped on an unselected tile: it adds the frame and the menu acts on all', async () => {
    const { one, tiles } = await mountThree();
    vi.useFakeTimers();
    try {
      hold(tiles[0]);
      tap(tiles[1]);
      await until(() => {
        expect(count()).toBe(w().web.widgets.cGallery.selection.count(2));
      });
      more(tiles[2]);
      await until(() => {
        expect(count()).toBe(w().web.widgets.cGallery.selection.count(3));
        expect(rows()).toContain(`${w().web.features.frameActions.rows.ref} (3)`);
      });
      expect(one.frames.selected).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the system Back clear the selection before it leaves the project', async () => {
    const { one, tiles } = await mountThree();
    vi.useFakeTimers();
    try {
      hold(tiles[0]);
      await until(() => {
        expect(one.router.currentRoute.value.query.select).toBe('1');
      });
      one.router.back();
      await until(() => {
        expect(count()).toBeUndefined();
        expect(one.router.currentRoute.value.query.select).toBeUndefined();
      });
      expect(one.router.currentRoute.value.path).toContain('/p/');
    } finally {
      vi.useRealTimers();
    }
  });
});
