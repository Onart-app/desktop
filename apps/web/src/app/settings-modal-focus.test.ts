import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showToast } from '../shared/ui/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { click, stubScrollArea, tilesOf } from './gallery-harness.ts';
import {
  atStudio,
  cleanupApps,
  ctrlComma,
  find,
  gear,
  linkReady,
  modal,
  onPage,
  openApp,
  pressOnFocus,
  setWidth,
  settingsReady,
  studioReady,
} from './settings-harness.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { until } from '../testing/until.ts';

beforeEach(() => {
  stubScrollArea();
  setWidth(1440);
});
afterEach(() => {
  cleanupApps();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

describe('focus', () => {
  it('makes what lies under the top bar inert while the window is open, and live again after', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    const under = (): HTMLElement => onPage('.p-studio__main');
    expect(under().closest('[inert]')).toBeNull();
    click(gear());
    await settingsReady();
    expect(under().closest('[inert]')).not.toBeNull();
    expect(onPage('.c-top-bar').closest('[inert]'), 'the bar stays live').toBeNull();
    expect(under().contains(modal()), 'the window is not inside the inert page').toBe(false);
    pressOnFocus('Escape');
    await atStudio(m);
    expect(under().closest('[inert]')).toBeNull();
  });

  it('goes back to the gear when the gear opened settings', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    click(gear());
    await settingsReady();
    pressOnFocus('Escape');
    await atStudio(m);
    await until(() => {
      expect(document.activeElement).toBe(gear());
    });
  });

  it('goes back to the element that had focus when a key opened settings', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    const tile = tilesOf(document.body)[1];
    tile?.setAttribute('tabindex', '0');
    tile?.focus();
    expect(document.activeElement).toBe(tile);
    ctrlComma();
    await settingsReady();
    pressOnFocus('Escape');
    await atStudio(m);
    await until(() => {
      expect(document.activeElement).toBe(tile);
    });
  });
});

describe('keys do not leak to the page behind', () => {
  it('stops Space, P, Ctrl+Enter, Ctrl+\\ and Del inside the window', async () => {
    const studio = fakeSettingsStudio();
    const m = await openApp('/', studio);
    await studioReady(m);
    // a selected frame is what Space and Del would act on
    const tile = tilesOf(document.body)[0];
    if (tile === undefined) {
      throw new Error('no tile');
    }
    click(tile);
    click(gear());
    await settingsReady();
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    try {
      onPage('[data-section="app"]').focus();
      for (const [code, init] of [
        ['Space', {}],
        ['KeyP', {}],
        ['Enter', { ctrlKey: true }],
        ['Backslash', { ctrlKey: true }],
        ['Delete', {}],
      ] as const) {
        pressOnFocus(code, init);
      }
      expect(heard, 'the window stopped them').not.toHaveBeenCalled();
      expect(
        m.router.currentRoute.value.query.frame,
        'Space did not open the preview',
      ).toBeUndefined();
      expect(find('[data-testid="preview"]')).toBeNull();
    } finally {
      window.removeEventListener('keydown', heard);
    }
  });

  it('lets the action history keys through, from inside the window and from the page behind it', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    click(gear());
    await settingsReady();
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    try {
      onPage('[data-section="app"]').focus();
      pressOnFocus('KeyZ', { ctrlKey: true });
      expect(heard, 'from inside').toHaveBeenCalledTimes(1);
      (document.activeElement as HTMLElement | null)?.blur();
      pressOnFocus('KeyY', { ctrlKey: true });
      expect(heard, 'from the body').toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('keydown', heard);
    }
  });

  it('stops the page behind when focus has left the window: Del and Ctrl+Enter reach nothing, Esc still closes', async () => {
    const studio = fakeSettingsStudio();
    const m = await openApp('/', studio);
    await studioReady(m);
    const tile = tilesOf(document.body)[0];
    if (tile === undefined) {
      throw new Error('no tile');
    }
    click(tile);
    click(gear());
    await settingsReady();
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    try {
      // a press that began on the backdrop, or a control removed under the pointer, leaves focus on the body
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).toBe(document.body);
      const del = pressOnFocus('Delete');
      pressOnFocus('Enter', { ctrlKey: true });
      pressOnFocus('Backslash', { ctrlKey: true });
      expect(heard, 'the window listeners of the page never hear them').not.toHaveBeenCalled();
      expect(del.defaultPrevented).toBe(false);
      expect(studio.gallery.calls.trash).toEqual([]);
      expect(studio.gallery.calls.submit).toEqual([]);
      expect(document.activeElement, 'focus came back to the window').toBe(modal());
      // a toast's button is outside the window as well
      showToast({ mark: 'setting', text: 'Готово', undo: () => undefined, redo: () => undefined });
      await until(() => {
        expect(find('.c-toast__undo')).not.toBeNull();
      });
      onPage('.c-toast__undo').focus();
      pressOnFocus('Delete');
      expect(studio.gallery.calls.trash).toEqual([]);
      expect(document.activeElement).toBe(modal());
      // and the window's own keys still work from the body
      (document.activeElement as HTMLElement | null)?.blur();
      pressOnFocus('Escape');
      await atStudio(m);
    } finally {
      window.removeEventListener('keydown', heard);
    }
  });

  it('leaves the keys of a menu that floats outside the window to the menu', async () => {
    const m = await openApp('/settings/llm', fakeSettingsStudio());
    await linkReady(m);
    const outside = document.createElement('div');
    outside.setAttribute('role', 'menu');
    const item = document.createElement('button');
    outside.append(item);
    document.body.append(outside);
    const heard = vi.fn();
    outside.addEventListener('keydown', heard);
    item.focus();
    pressOnFocus('ArrowDown');
    expect(heard).toHaveBeenCalledTimes(1);
    outside.remove();
  });
});

describe('the section', () => {
  it('follows settings.changed from elsewhere', async () => {
    const studio = fakeSettingsStudio();
    await openApp('/settings/llm', studio);
    await until(() => {
      expect(studio.gets()).toBe(1);
    });
    studio.gallery.studio.emit({
      id: 1,
      type: 'settings.changed',
      at: '2026-10-17T10:00:00.000Z',
      data: studio.settings,
    });
    await until(() => {
      expect(studio.gets()).toBe(2);
    });
  });
});
