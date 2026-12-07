import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { click, need, stubScrollArea, tilesOf } from './gallery-harness.ts';
import {
  atStudio,
  cleanupApps,
  ctrlComma,
  find,
  gear,
  linkReady,
  onPage,
  openApp,
  pressOn,
  pressOnFocus,
  sectionTitle,
  setWidth,
  settingsReady,
  studioReady,
} from './settings-harness.ts';

import type { Mounted } from './settings-harness.ts';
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

/** The route the studio shows with section `id` open over it. */
const withSettings = (m: Mounted, id: string): string => `/p/${m.studio.project}?settings=${id}`;

describe('opening settings', () => {
  it('opens on the gear over the studio, which stays mounted', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    const tile = tilesOf(document.body)[0];
    click(gear());
    await settingsReady();
    expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'app'));
    expect(find('.p-studio'), 'the studio is not unmounted').not.toBeNull();
    expect(tilesOf(document.body)[0], 'the same gallery node, nothing rebuilt').toBe(tile);
  });

  it('opens on Ctrl+, from the page and closes on the same key', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    const studioPath = await studioReady(m);
    expect(ctrlComma().defaultPrevented).toBe(true);
    await settingsReady();
    expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'app'));
    ctrlComma();
    await atStudio(m);
    expect(m.router.currentRoute.value.fullPath).toBe(studioPath);
  });

  it('opens over «Обране» as over a project', async () => {
    const m = await openApp('/favorites', fakeSettingsStudio());
    await until(() => {
      expect(find('.p-studio')).not.toBeNull();
    });
    click(gear());
    await settingsReady();
    expect(m.router.currentRoute.value.path).toBe('/favorites');
    expect(m.router.currentRoute.value.query.settings).toBe('app');
    pressOnFocus('Escape');
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe('/favorites');
    });
  });
});

describe('closing settings', () => {
  const openByGear = async (): Promise<Mounted> => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    click(gear());
    await settingsReady();
    return m;
  };

  it('reopens on the section last shown, not always the first', async () => {
    const m = await openByGear();
    click(onPage('[data-section="cloud"]'));
    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    });
    click(gear());
    await atStudio(m);
    click(gear());
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    expect(sectionTitle()).toBe(w().common.sectionCloudModels);
  });

  it('closes on Esc', async () => {
    const m = await openByGear();
    pressOnFocus('Escape');
    await atStudio(m);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it('closes on a press that begins and ends on the backdrop', async () => {
    const m = await openByGear();
    pressOn(onPage('[data-testid="settings-backdrop"]'));
    await atStudio(m);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it('stays open on a press inside the window', async () => {
    const m = await openByGear();
    pressOn(onPage('[data-testid="settings-section"]'));
    expect(m.router.currentRoute.value.query.settings).toBe('app');
  });

  it('leaves Esc to a field that took it first, and to a popover', async () => {
    const m = await openByGear();
    // a field with an unsent edit reverts the draft and marks the press as taken
    const field = document.createElement('input');
    field.addEventListener('keydown', (event) => {
      event.preventDefault();
    });
    onPage('.p-settings__body').append(field);
    field.focus();
    pressOnFocus('Escape');
    expect(m.router.currentRoute.value.query.settings).toBe('app');
    pressOnFocus('Escape', { cancelable: true });
    expect(m.router.currentRoute.value.query.settings).toBe('app');
    field.remove();
    // the window's own focus: the next Esc closes it
    onPage('[data-section="app"]').focus();
    pressOnFocus('Escape');
    await atStudio(m);
  });
});

describe('links, redirects and history', () => {
  it('opens a deep link and closing drops the query', async () => {
    const m = await openApp('/settings/cloud', fakeSettingsStudio());
    await linkReady(m);
    expect(sectionTitle()).toBe(w().common.sectionCloudModels);
    expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'cloud'));
    click(onPage('.p-settings__head button'));
    await atStudio(m);
    expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}`);
  });

  it('opens the same window on a query link, which survives the first-project redirect', async () => {
    const m = await openApp('/?settings=models', fakeSettingsStudio());
    await linkReady(m);
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'local-models'));
    });
    expect(sectionTitle()).toBe(w().common.sectionLocalModels);
    expect(find('[data-testid="settings-models"]')).not.toBeNull();
  });

  it('keeps the frames drawn when a bare query link with an old catalog id opens over a project', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    expect(tilesOf(document.body).length).toBeGreaterThan(0);
    click(gear());
    await settingsReady();
    await m.router.push('/?settings=models');
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'local-models'));
    });
    await until(() => {
      expect(tilesOf(document.body).length, 'the gallery behind the window').toBeGreaterThan(0);
    });
    expect(find('.c-gallery')?.getAttribute('aria-busy')).toBe('false');
  });

  it('opens «Локальні моделі» at the type an old catalog id names, and the address says the section it became', async () => {
    const m = await openApp('/settings/helpers', fakeSettingsStudio());
    await linkReady(m);
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'local-models'));
    });
    expect(sectionTitle()).toBe(w().common.sectionLocalModels);
    expect(find('[data-testid="settings-helpers"]')).not.toBeNull();
  });

  it('sends an unknown section, and an empty one, to the first on desktop', async () => {
    const m = await openApp('/settings/nope', fakeSettingsStudio());
    await linkReady(m);
    expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'app'));
    await m.router.replace({ query: { settings: '' } });
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'app'));
    });
    expect(sectionTitle()).toBe(w().web.pages.pSettings.sections.app);
  });

  it('keeps one entry while the sections switch, so Back leaves settings', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);
    click(gear());
    await settingsReady();
    click(onPage('[data-section="cloud"]'));
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(withSettings(m, 'cloud'));
    });
    m.router.back();
    await atStudio(m);
  });

  it('keeps the other query keys of the page it opened over', async () => {
    const studio = fakeSettingsStudio();
    const m = await openApp(`/p/${studio.project}?x=1`, studio);
    await studioReady(m);
    click(gear());
    await settingsReady();
    expect(m.router.currentRoute.value.query).toEqual({ x: '1', settings: 'app' });
    pressOnFocus('Escape');
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(`/p/${studio.project}?x=1`);
    });
  });
});

describe('the queue popover and the settings', () => {
  it('closes when the settings open over it (a key does that), so Esc has one layer to close', async () => {
    const studio = fakeSettingsStudio();
    const m = await openApp(`/p/${studio.project}`, studio);
    await until(() => {
      expect(document.body.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
    });
    click(need(document.body, '[data-testid="queue-trigger"]'));
    await until(() => {
      expect(document.body.querySelector('[data-testid="queue-popover"]')).not.toBeNull();
    });

    await m.router.push({ query: { settings: 'app' } });
    await settingsReady();
    await until(() => {
      expect(document.body.querySelector('[data-testid="queue-popover"]')).toBeNull();
    });

    pressOnFocus('Escape');
    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBeUndefined();
    });
  });
});

describe('the preview', () => {
  it('keeps the open frame under the settings, and closing them returns to it', async () => {
    const studio = fakeSettingsStudio();
    const frame = studio.gallery.frames[0]?.id ?? '';
    const m = await openApp(`/p/${studio.project}?frame=${frame}`, studio);
    await until(() => {
      expect(find('[data-testid="preview"]')).not.toBeNull();
    });
    click(gear());
    await settingsReady();
    expect(m.router.currentRoute.value.query).toEqual({ frame, settings: 'app' });
    expect(find('[data-testid="preview"]'), 'the viewer stays under the modal').not.toBeNull();
    pressOnFocus('Escape');
    await until(() => {
      expect(m.router.currentRoute.value.query).toEqual({ frame });
      expect(find('[data-testid="preview"]')).not.toBeNull();
    });
  });
});
