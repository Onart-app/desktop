import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openApp, settingsReady, useSectionHarness } from './settings-harness.ts';

useSectionHarness();

const status = () => onPage('[data-testid="settings-first-run"]').textContent;

describe('the first-run row of «Застосунок»', () => {
  it('opens the window on its first screen, and its status follows how the window was left', async () => {
    const words = w().web.pages.pSettings.firstRun;
    const m = await openApp('/settings/app', fakeSettingsStudio());
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="first-run-open"]')).not.toBeNull();
    });
    expect(status()).toContain(words.status.pending);

    click(onPage('[data-testid="first-run-open"]'));
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).not.toBeNull();
    });
    expect(find('[data-testid="settings-first-run"]')).toBeNull();

    click(onPage('[data-testid="first-run-dismiss"]'));
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    await m.router.push({ query: { settings: 'app' } });
    await until(() => {
      expect(find('[data-testid="settings-first-run"]')).not.toBeNull();
    });
    expect(status()).toContain(words.status.skipped);
  });
});
