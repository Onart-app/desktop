import { describe, expect, it, vi } from 'vitest';

import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { click } from './gallery-harness.ts';
import { openNetwork, useNetworkHarness } from './network-harness.ts';
import { find } from './settings-harness.ts';

useNetworkHarness();

/** The name the studio holds serves other devices, on https only. */
const NAME = 'https://onart.local:9244';

/** The element, or a failure that says it is missing. */
function must(el: HTMLElement | null): HTMLElement {
  if (el === null) {
    throw new Error('the element is not drawn');
  }
  return el;
}

describe('«Мережа»: the PC address while the studio holds a name', () => {
  it('opens the loopback http address, never the name, in a new tab without an opener (the shell sends that window to the system browser)', async () => {
    const open = vi.fn(() => null);
    vi.stubGlobal('open', open);
    const studio = fakeNetworkStudio();
    studio.networkInForce = { ...studio.networkInForce, nameUrl: NAME };
    await openNetwork(studio);
    click(must(find('[data-testid="network-pc"] [data-testid="network-address-open"]')));
    expect(open).toHaveBeenCalledWith('http://127.0.0.1:9240', '_blank', 'noopener');
    vi.unstubAllGlobals();
  });
});
