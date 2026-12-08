import { afterEach, describe, expect, it } from 'vitest';

import { language, setLanguage, w } from '../shared/i18n/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { useAppHarness } from './app-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openSectionAt } from './settings-harness.ts';

useAppHarness();

afterEach(async () => {
  document.documentElement.removeAttribute('data-theme');
  await setLanguage('uk', ['uk-UA']);
});

/** Opens the select `testid` and picks its entry whose text starts with `name`. */
async function pickEntry(testid: string, name: string): Promise<void> {
  click(onPage(`[data-testid="${testid}"]`));
  await until(() => {
    expect(find('[role="menu"]')).not.toBeNull();
  });
  const row = [
    ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'),
  ].find((one) => one.textContent.trim().startsWith(name));
  if (row === undefined) {
    throw new Error(`no entry ${name} in ${testid}`);
  }
  click(row);
}

describe('the device’s look in «Застосунок»', () => {
  it('redraws the studio in English and back with a pick of the language, and wears the theme with a pick of the theme, on a device with no shell', async () => {
    await openSectionAt('/settings/app', 'settings-look', fakeSettingsStudio());
    expect(onPage('[data-testid="look-language"]').textContent).toContain(
      w().web.widgets.cSettingsApp.look.language.label,
    );
    expect(onPage('[data-testid="look-language"]').parentElement).toBe(
      onPage('[data-testid="look-theme"]').parentElement,
    );

    await pickEntry('look-language', 'English');
    await until(() => {
      expect(language.value).toBe('en');
      expect(onPage('[data-testid="look-language"]').textContent).toContain('Language');
    });
    expect(JSON.parse(localStorage.getItem('onart.look') ?? '{}')).toMatchObject({
      language: 'en',
    });

    await pickEntry('look-language', w().web.widgets.cSettingsApp.look.language.uk);
    await until(() => {
      expect(language.value).toBe('uk');
    });

    await pickEntry('look-theme', 'Світла');
    await until(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
    expect(JSON.parse(localStorage.getItem('onart.look') ?? '{}')).toMatchObject({
      theme: 'light',
    });
  });
});
