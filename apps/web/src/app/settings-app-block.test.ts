import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { fakeUpdateStudio, statusWith } from '../testing/update-studio.ts';
import { installShell } from '../testing/app-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  find,
  onPage,
  openApp,
  setHost,
  settingsReady,
  useSectionHarness,
} from './settings-harness.ts';

import type { UpdateStatus } from '@onart/contracts';

useSectionHarness({
  after: () => {
    Reflect.deleteProperty(window, 'onartShell');
  },
});

const NOTES = '- a new thing';
const NOTHING_NEWER: UpdateStatus = { ...statusWith('0.2.0', ''), available: null };
const line = () => onPage('[data-testid="update-line"]').textContent.trim();

/** «Застосунок» drawn with the Onart block on `status`. */
async function openBlock(status: UpdateStatus) {
  const studio = fakeUpdateStudio(status);
  const m = await openApp('/settings/app', studio);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="update-line"]')).not.toBeNull();
  });
  return { ...m, studio };
}

describe('the Onart block of «Застосунок»', () => {
  it('says the latest version is installed and offers «Перевірити», with no act to install', async () => {
    await openBlock(NOTHING_NEWER);
    expect(line()).toBe(w().web.widgets.cSettingsUpdate.latest);
    expect(find('[data-testid="update-check"]')).not.toBeNull();
    expect(find('[data-testid="update-install"]')).toBeNull();
    expect(find('[data-testid="update-notes"]')).toBeNull();
  });

  it('names a newer version and shows its notes with «Оновити», which starts the update once', async () => {
    const { studio } = await openBlock(statusWith('0.2.0', NOTES));
    expect(line()).toBe(w().web.widgets.cSettingsUpdate.available('0.2.0'));
    expect(onPage('[data-testid="update-notes"]').textContent).toContain(NOTES);
    expect(find('[data-testid="update-check"]')).toBeNull();
    click(onPage('[data-testid="update-install"]'));
    await until(() => {
      expect(studio.applies()).toBe(1);
    });
  });

  it('shows the state and no act on another device', async () => {
    setHost('192.168.1.20');
    await openBlock(statusWith('0.2.0', NOTES));
    expect(line()).toBe(w().web.widgets.cSettingsUpdate.available('0.2.0'));
    for (const act of ['update-check', 'update-install', 'update-cancel']) {
      expect(find(`[data-testid="${act}"]`)).toBeNull();
    }
  });

  it('opens «Подяки» from its button', async () => {
    const { router } = await openBlock(NOTHING_NEWER);
    click(onPage('[data-testid="update-credits"]'));
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('credits');
    });
  });
});

describe('the rows of «Застосунок»', () => {
  it('draws no keys of the sources, and gives the left cell the row where the shell draws no right one', async () => {
    await openApp('/settings/app', fakeSettingsStudio());
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="settings-single-letter"]')).not.toBeNull();
    });
    expect(find('[data-testid="settings-source-keys"]')).toBeNull();
    expect(find('[data-testid="app-data"]')).toBeNull();
    expect(find('[data-testid="app-autostart"]')).toBeNull();
    // the cell's row holds the one-letter keys alone
    expect(
      onPage('[data-testid="settings-single-letter"]').parentElement?.parentElement?.children,
    ).toHaveLength(1);
  });

  it('puts the shell’s data folder and login item beside the gallery folder and the one-letter keys', async () => {
    installShell();
    await openApp('/settings/app', fakeSettingsStudio());
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="app-data"]')).not.toBeNull();
      expect(find('[data-testid="app-autostart"]')).not.toBeNull();
    });
    expect(onPage('[data-testid="app-data"]').parentElement).toBe(
      onPage('[data-testid="settings-folders"]').parentElement,
    );
    expect(onPage('[data-testid="app-autostart"]').parentElement?.parentElement).toBe(
      onPage('[data-testid="settings-single-letter"]').parentElement?.parentElement,
    );
  });
});

describe('«Хмарні моделі»', () => {
  it('ends with «Ключі джерел», whose gear opens the keys page', async () => {
    await openApp('/settings/cloud', fakeSettingsStudio());
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="settings-source-keys"]')).not.toBeNull();
    });
    // the row of the keys is the last of the section's page
    expect(
      onPage('[data-testid="settings-source-keys"]').parentElement?.nextElementSibling,
    ).toBeNull();
    click(onPage('[data-testid="source-keys-open"]'));
    await until(() => {
      expect(find('[data-testid="source-keys-page"]')).not.toBeNull();
    });
  });
});
