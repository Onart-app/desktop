import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { useAppHarness } from './app-harness.ts';
import { text } from './folders-harness.ts';
import { openApp, settingsReady } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useAppHarness();

describe('the «Застосунок» section: where it exists', () => {
  it('opens on its part «Теки» from the old links of «Оточення» and «Теки»', async () => {
    for (const old of ['environment', 'folders']) {
      const m = await openApp(`/settings/${old}`, fakeSettingsStudio());
      await settingsReady();
      await until(() => {
        expect(m.router.currentRoute.value.query.settings).toBe('app');
      });
      expect(text('.p-settings__title')).toBe(w().web.pages.pSettings.sections.app);
      setPage();
    }
  });
});
