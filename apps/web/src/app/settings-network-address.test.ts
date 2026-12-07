import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { click } from './gallery-harness.ts';
import { openNetwork, toasts, useNetworkHarness } from './network-harness.ts';
import { onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useNetworkHarness();

const WIFI = 'http://192.168.1.20:9240';

describe('«Адреса для інших пристроїв»: one address', () => {
  it('copies the address on a click and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await openNetwork(fakeNetworkStudio());
    click(onPage('[data-testid="network-others"] [data-testid="network-address-value"]'));
    await until(() => {
      expect(toasts()).toEqual([w().web.entities.settings.copied.address]);
    });
    expect(writeText).toHaveBeenCalledWith(WIFI);
  });
});
