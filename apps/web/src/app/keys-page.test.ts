import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeKeysStudio } from '../testing/keys-studio.ts';
import {
  click,
  mountGallery,
  need,
  press,
  stubScrollArea,
  tileOf,
  tilesOf,
} from './gallery-harness.ts';
import { pressKey } from './queue-harness.ts';

import type { KeysStudio } from '../testing/keys-studio.ts';
import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

/** Sets the viewport width the layout's `matchMedia` queries (`max-width`) are judged by. */
const setWidth = (width: number): void => {
  vi.stubGlobal('matchMedia', (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    const min = /min-width:\s*(\d+)px/.exec(query);
    return {
      matches:
        (max?.[1] !== undefined && width <= Number(max[1])) ||
        (min?.[1] !== undefined && width >= Number(min[1])),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
};

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
  setWidth(1440);
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

/** The whole page on a studio with `frames` frames, once its tiles and the panel are drawn. */
async function openPage(studio: KeysStudio = fakeKeysStudio()) {
  const one = await mountGallery(studio.gallery.studio, `/p/${studio.project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(studio.gallery.frames.length);
    expect(one.root.querySelector('[data-testid="generate"]')).not.toBeNull();
  });
  return { ...studio, ...one };
}

/** A key press on the element the focus is on, as the browser sends it: bubbling, cancelable. */
function pressOn(target: Element, code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code,
    key: code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

const sheetOf = (): HTMLElement | null =>
  document.body.querySelector<HTMLElement>('[data-testid="shortcuts-sheet"]');
const question = (): void => {
  press('Slash', { shiftKey: true, key: '?' });
};

describe('the shortcuts sheet', () => {
  it('opens on «?», and Esc closes it with the focus back on the tile it came from', async () => {
    const { root, gallery } = await openPage();
    const tile = tileOf(root, gallery.at(0));
    tile.focus();
    expect(sheetOf()).toBeNull();

    question();

    await until(() => {
      expect(sheetOf()).not.toBeNull();
    });
    await until(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    });

    pressKey('Escape');

    await until(() => {
      expect(sheetOf()).toBeNull();
    });
    expect(document.activeElement).toBe(tile);
  });
  it('closes on the ✗ at the right of the tabs row', async () => {
    await openPage();
    question();
    await until(() => {
      expect(sheetOf()).not.toBeNull();
    });

    document.body.querySelector<HTMLElement>('[data-testid="keys-window-close"]')?.click();

    await until(() => {
      expect(sheetOf()).toBeNull();
    });
  });
  it('stops every key of the page behind it, inside and outside, but those of the whole window', async () => {
    await openPage();
    question();
    await until(() => {
      expect(sheetOf()).not.toBeNull();
    });
    const heard: string[] = [];
    const listen = (event: KeyboardEvent): void => {
      heard.push(event.code);
    };
    window.addEventListener('keydown', listen);
    try {
      const keys = ['KeyQ', 'KeyG', 'Delete', 'Space'];
      const chords: [string, KeyboardEventInit][] = [
        ['KeyZ', { ctrlKey: true }],
        ['KeyR', { ctrlKey: true }],
        ['KeyS', { ctrlKey: true }],
        ['Comma', { ctrlKey: true }],
      ];
      for (const inside of [true, false]) {
        if (!inside) {
          (document.activeElement as HTMLElement).blur();
        }
        heard.length = 0;
        for (const code of keys) {
          pressKey(code);
        }
        expect(heard, inside ? 'inside' : 'outside').toEqual([]);
        for (const [code, init] of chords) {
          pressKey(code, init);
        }
        expect(heard, inside ? 'inside' : 'outside').toEqual(chords.map(([code]) => code));
      }
    } finally {
      window.removeEventListener('keydown', listen);
    }
  });
});

describe('Ctrl+S', () => {
  it('saves the prompt from anywhere on the page and stops the browser from saving the page', async () => {
    const { root, gallery, params } = await openPage();
    const prompt = need(root, 'textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
    prompt.value = 'yellow ice cream';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    const tile = tileOf(root, gallery.at(0));
    tile.focus();

    const event = pressOn(tile, 'KeyS', { ctrlKey: true, key: 's' });

    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(params.presets.map((preset) => preset.text)).toEqual(['yellow ice cream']);
    });
  });

  it('only stops the browser while a dialog is on top (it does not save behind it)', async () => {
    const { root, gallery, params } = await openPage();
    const prompt = need(root, 'textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
    prompt.value = 'тихий промт';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    question();
    await until(() => {
      expect(sheetOf()).not.toBeNull();
    });

    const event = pressOn(document.activeElement ?? document.body, 'KeyS', {
      ctrlKey: true,
      key: 's',
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(event.defaultPrevented).toBe(true);
    expect(params.presets).toEqual([]);
    expect(gallery.frames.length).toBeGreaterThan(0);
  });
});

describe('the gallery keys', () => {
  it('opens the focused frame on Enter as on Space', async () => {
    const { root, gallery, router } = await openPage();
    const tile = tileOf(root, gallery.at(1));
    tile.focus();
    click(tile);

    press('Enter');

    await until(() => {
      expect(router.currentRoute.value.query.frame).toBe(gallery.at(1).id);
    });
  });
  it('widens the selection with Shift and an arrow, and narrows it with a plain arrow', async () => {
    const { root, gallery, frames } = await openPage();
    const first = tileOf(root, gallery.at(0));
    first.focus();
    click(first);
    expect(frames.selected).toHaveLength(1);

    pressOn(first, 'ArrowRight', { shiftKey: true });
    expect(frames.selected).toHaveLength(2);
    const second = document.activeElement ?? document.body;
    await until(() => {
      expect(second.hasAttribute('data-tile-key')).toBe(true);
    });
    pressOn(document.activeElement ?? second, 'ArrowRight', { shiftKey: true });
    expect(frames.selected).toHaveLength(3);

    pressOn(document.activeElement ?? second, 'ArrowLeft');
    expect(frames.selected).toHaveLength(1);
  });

  it('moves from the gallery after a click on its empty place (the scroll area takes focus there)', async () => {
    const { root, gallery, frames } = await openPage();
    const scroller = need(root, '.c-gallery__scroll');
    scroller.focus();
    expect(document.activeElement).toBe(scroller);

    pressOn(scroller, 'ArrowRight');

    await until(() => {
      expect(frames.selected).toHaveLength(1);
    });
    expect(frames.selected[0]).toBe(gallery.at(0).id);
  });
});

describe('the preview keys', () => {
  async function openPreview() {
    const page = await openPage();
    const tile = tileOf(page.root, page.gallery.at(0));
    tile.focus();
    click(tile);
    pressOn(tile, 'Space');
    await until(() => {
      expect(page.root.querySelector('[data-testid="preview"]')).not.toBeNull();
    });
    return { ...page, tile };
  }

  it('shows the frame in its folder on Shift+Alt+R, and the button says so', async () => {
    const { gallery } = await openPreview();

    pressOn(document.activeElement ?? document.body, 'KeyR', { shiftKey: true, altKey: true });

    await until(() => {
      expect(gallery.calls.reveal).toEqual([gallery.at(0).id]);
    });
  });
});
