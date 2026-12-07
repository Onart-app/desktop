import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { escape, openNetwork, text, useNetworkHarness } from './network-harness.ts';
import { find, onPage } from './settings-harness.ts';

useNetworkHarness();

const rightSwitch = (right: string): HTMLElement =>
  onPage(`[data-testid="rights-switch-${right}"]`);
const isOn = (right: string): boolean => rightSwitch(right).getAttribute('aria-checked') === 'true';
const rowText = (): string => text('[data-testid="network-rights"]');

/** The page of the rights, opened from the row's gear. */
async function openPage(): Promise<void> {
  click(onPage('[data-testid="network-rights-open"]'));
  await until(() => {
    expect(find('[data-testid="rights-page"]')).not.toBeNull();
  });
}

describe('«Що можна з інших пристроїв» on this PC', () => {
  it('sends one settings.set of remote.rights per press, and the row follows what is on', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    await openPage();

    click(rightSwitch('models'));
    await until(() => {
      expect(studio.remoteSets).toEqual([{ rights: { models: true } }]);
      expect(isOn('models')).toBe(true);
    });
    click(rightSwitch('generate'));
    await until(() => {
      expect(studio.remoteSets).toEqual([
        { rights: { models: true } },
        { rights: { generate: false } },
      ]);
    });

    escape();
    await until(() => {
      expect(find('[data-testid="rights-page"]')).toBeNull();
      expect(rowText()).toContain(w().web.entities.settings.rights.models.title);
      expect(rowText()).not.toContain(w().web.entities.settings.rights.generate.title);
    });
  });
});

describe('«Що можна з інших пристроїв» on another device', () => {
  it('shows the page read-only: every switch disabled, none sends anything', async () => {
    setHost('192.168.1.20');
    const studio = fakeNetworkStudio();
    studio.settings = {
      ...studio.settings,
      remote: {
        rights: { generate: true, models: true, engine: false, settings: false, destroy: false },
      },
    };
    await openNetwork(studio);
    expect(rowText()).toContain(
      `${w().web.entities.settings.rights.generate.title}, ${w().web.entities.settings.rights.models.title}`,
    );
    await openPage();

    expect(['generate', 'models', 'engine'].map(isOn)).toEqual([true, true, false]);
    for (const right of ['generate', 'models', 'engine', 'settings', 'destroy']) {
      expect(rightSwitch(right).getAttribute('aria-disabled')).toBe('true');
    }
    click(rightSwitch('engine'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.remoteSets).toEqual([]);
    expect(isOn('engine')).toBe(false);
  });
});
