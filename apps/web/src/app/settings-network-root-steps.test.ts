import { describe, expect, it } from 'vitest';

import { rootPlatforms } from '../entities/settings/index.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { escape, openNetwork, useNetworkHarness } from './network-harness.ts';
import { find, onPage } from './settings-harness.ts';

useNetworkHarness();

const ROOT_FINGERPRINT = Array.from({ length: 32 }, () => 'AB').join(':');
const stepCount = (platform: string): number =>
  onPage(`[data-testid="root-steps-${platform}"]`).querySelectorAll('li').length;

describe("the root row's «Як встановити»", () => {
  it('opens the steps page of both platforms in place of the rows, and Esc comes back to the rows', async () => {
    const studio = fakeNetworkStudio();
    studio.networkInForce = { ...studio.networkInForce, rootFingerprint: ROOT_FINGERPRINT };
    await openNetwork(studio);

    click(onPage('[data-testid="network-root-steps-open"]'));
    await until(() => {
      expect(find('[data-testid="root-steps-page"]')).not.toBeNull();
    });
    // every platform of the guide's own steps stands on the page, with all its steps
    expect(rootPlatforms().map((one) => stepCount(one.id))).toEqual(
      rootPlatforms().map((one) => one.steps.length),
    );

    escape();
    await until(() => {
      expect(find('[data-testid="root-steps-page"]')).toBeNull();
      expect(find('[data-testid="network-root-steps-open"]')).not.toBeNull();
    });
  });
});
