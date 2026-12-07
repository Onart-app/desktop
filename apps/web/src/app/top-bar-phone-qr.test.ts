import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLanAskStore } from '../entities/settings/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  cleanupApps,
  ctrlComma,
  find,
  openApp,
  pressOnFocus,
  settingsReady,
  setWidth,
  studioReady,
} from './settings-harness.ts';

import type { NetworkStudio } from '../testing/network-studio.ts';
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

/** The element, or a failure that says it is missing. */
function must(el: HTMLElement | null): HTMLElement {
  if (el === null) {
    throw new Error('the element is not drawn');
  }
  return el;
}
const trigger = (): HTMLElement | null => find('[data-testid="phone-qr-trigger"]');
const switchControl = (): HTMLElement | null => find('[data-testid="phone-qr-lan-switch"]');

/** The studio page on `studio`, drawn, with the settings answered. */
async function open(studio: NetworkStudio = fakeNetworkStudio()): Promise<NetworkStudio> {
  const m = await openApp('/', studio);
  await studioReady(m);
  await until(() => {
    expect(find('[data-settings-gear]')).not.toBeNull();
  });
  return studio;
}

describe('the top bar’s phone icon', () => {
  it('turns nothing on with no password set: the first enable opens «Мережа» with its password form', async () => {
    const studio = fakeNetworkStudio();
    studio.settings = { ...studio.settings, network: { ...studio.settings.network, lan: false } };
    await open(studio);
    await until(() => {
      expect(trigger()).not.toBeNull();
    });
    click(must(trigger()));
    await until(() => {
      expect(switchControl()).not.toBeNull();
    });
    click(must(switchControl()));
    await until(() => {
      expect(find('[data-testid="network-password-field"]')).not.toBeNull();
    });
    expect(studio.sets).toEqual([]);
  });

  it('drops an ask «Мережа» never took when the settings close, so the form does not open by itself later', async () => {
    await open();
    const asked = useLanAskStore();
    asked.pending = true;
    // the settings open on another section: «Мережа» is not drawn and cannot take the ask
    ctrlComma();
    await settingsReady();
    expect(find('[data-testid="settings-network"]')).toBeNull();
    pressOnFocus('Escape');
    await until(() => {
      expect(find('[data-settings-modal]')).toBeNull();
    });
    expect(asked.pending).toBe(false);
  });

  it('a press of the access switch sends ONE settings.set', async () => {
    const studio = await open();
    await until(() => {
      expect(trigger()).not.toBeNull();
    });
    click(must(trigger()));
    await until(() => {
      expect(switchControl()).not.toBeNull();
    });
    click(must(switchControl()));
    await until(() => {
      expect(studio.sets).toEqual([{ lan: false }]);
    });
  });
});
