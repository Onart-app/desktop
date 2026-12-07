import { beforeEach, describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeEnvironmentStudio } from '../testing/environment-studio.ts';
import { until } from '../testing/until.ts';
import {
  INSTALLED,
  openEnvironmentSection,
  text,
  useEnvironmentHarness,
  WIZARD_KEY,
} from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import {
  cleanupApps,
  find,
  onPage,
  openApp,
  pressOnFocus,
  studioReady,
} from './settings-harness.ts';

import type { EnvironmentStudio } from '../testing/environment-studio.ts';
import type { HardwareSummary } from '@onart/contracts';

useEnvironmentHarness();

/** A PC with no video card. */
const NO_CARD: HardwareSummary = {
  build: 'cpu',
  tier: 'none',
  budgetMb: null,
  device: null,
  warnings: [],
};

/** A studio whose engine is not installed and whose switch «Локальна генерація» is off. */
const switchedOff = (): EnvironmentStudio => {
  const studio = fakeEnvironmentStudio({ state: 'not-installed' });
  studio.settings = {
    ...studio.settings,
    engine: { flags: [], pending: false, dropped: [], local: false },
  };
  return studio;
};

describe('the switch «Локальна генерація»', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('off on the first run’s engine step leaves no download act, and the next start opens no first run', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    await openApp('/', studio);
    await until(() => {
      expect(find('[data-testid="env-action"]')).not.toBeNull();
    });
    click(onPage('[data-testid="engine-local-switch"]'));
    await until(() => {
      expect(find('[data-testid="env-action"]')).toBeNull();
    });
    expect(find('[data-testid="env-connect-server"]')).not.toBeNull();
    expect(studio.localSets).toEqual([false]);
    expect(studio.calls).toEqual([]);

    // a start of the studio that now holds the switch off: the window, closed for now and not dismissed for good, does not open
    pressOnFocus('Escape');
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    cleanupApps();
    const reloaded = fakeEnvironmentStudio({ state: 'not-installed' });
    reloaded.settings = studio.settings;
    const again = await openApp('/', reloaded);
    await studioReady(again);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    expect(find('[data-testid="first-run-box"]')).toBeNull();
    expect(localStorage.getItem(WIZARD_KEY)).toBeNull();
  });

  it('turned on in «Локальний рушій» offers «Завантажити рушій» at once, with no restart', async () => {
    localStorage.setItem(WIZARD_KEY, '1');
    const studio = switchedOff();
    await openEnvironmentSection(studio);
    await until(() => {
      expect(find('[data-testid="engine-local"]')).not.toBeNull();
    });
    expect(find('[data-testid="env-action"]')).toBeNull();
    expect(text('[data-testid="settings-environment"]')).toContain(
      w().web.entities.environment.localOff,
    );
    click(onPage('[data-testid="engine-local-switch"]'));
    await until(() => {
      expect(find('[data-testid="env-action"]')).not.toBeNull();
    });
    expect(studio.localSets).toEqual([true]);
    expect(studio.calls).toEqual([]);
  });

  it.each([
    ['an installed engine', () => fakeEnvironmentStudio(INSTALLED)],
    [
      'a PC with no video card',
      () => {
        const studio = fakeEnvironmentStudio({ state: 'not-installed' });
        studio.setHardware(NO_CARD);
        return studio;
      },
    ],
  ])('is not shown for %s', async (_name, studioOf) => {
    localStorage.setItem(WIZARD_KEY, '1');
    await openEnvironmentSection(studioOf());
    await until(() => {
      expect(find('[data-testid="settings-environment"]')).not.toBeNull();
    });
    expect(find('[data-testid="engine-local"]')).toBeNull();
  });
});
