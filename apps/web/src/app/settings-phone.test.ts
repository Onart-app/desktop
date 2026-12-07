import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  atStudio,
  cleanupApps,
  find,
  linkReady,
  modal,
  onPage,
  openApp,
  phoneStudioReady,
  pressOnFocus,
  setWidth,
  settingsReady,
} from './settings-harness.ts';
import { until } from '../testing/until.ts';

beforeEach(() => {
  stubScrollArea();
  setWidth(390);
});
afterEach(() => {
  cleanupApps();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

/** The phone's bar has no gear: «Налаштування» is a row of the «⋯» sheet. */
async function pressSettingsRow(): Promise<void> {
  click(onPage('[data-testid="top-bar-more"]'));
  await until(() => {
    expect(find('[data-testid="more-settings"]')).not.toBeNull();
  });
  click(onPage('[data-testid="more-settings"]'));
}

describe('the phone', () => {
  it('walks ← from a section to the list to the studio, with no top bar or tabs inside', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await phoneStudioReady(m);
    await pressSettingsRow();
    await until(() => {
      expect(find('[data-testid="settings-page"]')).not.toBeNull();
    });
    expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}?settings=`);
    expect(modal().querySelector('.c-top-bar'), 'no top bar inside').toBeNull();
    expect(modal().querySelector('.c-segmented'), 'no tabs inside').toBeNull();
    expect(onPage('.p-settings__bar-title').textContent).toBe(w().common.settings);
    expect(find('[data-testid="settings-section"]')).toBeNull();
    await until(() => {
      expect(document.activeElement).toBe(onPage('[data-section="app"]'));
    });

    click(onPage('[data-section="cloud"]'));
    await settingsReady();
    expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}?settings=cloud`);
    expect(onPage('.p-settings__bar-title').textContent).toBe(w().common.sectionCloudModels);
    expect(find('.p-settings__head'), 'no × on the phone').toBeNull();
    expect(find('.c-settings-nav')).toBeNull();

    click(onPage('[data-testid="settings-back"]'));
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}?settings=`);
      expect(find('[data-testid="settings-section"]')).toBeNull();
    });
    await until(() => {
      expect(document.activeElement, 'the list focuses the row it came from').toBe(
        onPage('[data-section="cloud"]'),
      );
    });

    click(onPage('[data-testid="settings-back"]'));
    await atStudio(m);
  });

  it('steps a deep link to a section back through the list, then out', async () => {
    const m = await openApp('/settings/llm', fakeSettingsStudio());
    await linkReady(m);
    await until(() => {
      expect(
        document.activeElement,
        'the section, not ← (its ring and tooltip cover the text)',
      ).toBe(onPage('[data-testid="settings-section"]'));
    });
    click(onPage('[data-testid="settings-back"]'));
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}?settings=`);
    });
    click(onPage('[data-testid="settings-back"]'));
    await atStudio(m);
  });

  it('closes the whole page on Esc, from a section pushed over the list', async () => {
    const m = await openApp('/', fakeSettingsStudio());
    await phoneStudioReady(m);
    await pressSettingsRow();
    await until(() => {
      expect(find('.c-settings-nav')).not.toBeNull();
    });
    click(onPage('[data-section="cloud"]'));
    await settingsReady();
    pressOnFocus('Escape');
    await atStudio(m);
  });
});
