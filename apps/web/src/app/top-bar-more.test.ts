import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setPage } from '../testing/dom-fixture.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { until } from '../testing/until.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import { cleanupApps, find, openApp, setWidth, studioReady } from './settings-harness.ts';

beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  cleanupApps();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

/** The studio page at `width`, drawn with the bar's gear. */
async function openAt(width: number): Promise<void> {
  setWidth(width);
  const m = await openApp('/', fakeNetworkStudio());
  await studioReady(m);
  await until(() => {
    expect(find('[data-settings-gear]')).not.toBeNull();
  });
}

/** Presses the bar's button with `testid`. */
function press(testid: string): void {
  const button = find(`[data-testid="${testid}"]`);
  if (button === null) {
    throw new Error(`${testid} is not drawn`);
  }
  click(button);
}

describe('the PC bar at a narrow tab', () => {
  it('keeps the keys and QR icons in the bar from 768 px up, and opens what they stand for', async () => {
    await openAt(800);

    expect(find('[data-testid="top-bar-more"]')).toBeNull();
    press('shortcuts-trigger');
    await until(() => {
      expect(find('[data-testid="shortcuts-sheet"]')).not.toBeNull();
    });

    press('phone-qr-trigger');
    await until(() => {
      expect(find('[data-testid="phone-qr-panel"]')).not.toBeNull();
    });
  });
});

describe('the phone’s menu sheet', () => {
  it('lists neither the keys nor the phone’s QR on a finger, though the page is open by the PC’s own address', async () => {
    setWidth(390);
    // a touch screen: no hover (the viewport is the phone's)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('hover: none') || query.includes('max-width'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const m = await openApp('/', fakeNetworkStudio());
    await studioReady(m);
    const button = find('[data-testid="top-bar-more"]');
    if (button === null) {
      throw new Error('the menu button is not drawn');
    }

    click(button);
    await until(() => {
      expect(find('[data-testid="more-settings"]')).not.toBeNull();
    });
    expect(find('[data-testid="more-keys"]')).toBeNull();
    expect(find('[data-testid="more-qr"]')).toBeNull();
  });

  it('opens the phone’s address panel from its QR row', async () => {
    setWidth(390);
    const m = await openApp('/', fakeNetworkStudio());
    await studioReady(m);
    const button = find('[data-testid="top-bar-more"]');
    if (button === null) {
      throw new Error('the menu button is not drawn');
    }

    click(button);
    let row: HTMLElement | null = null;
    await until(() => {
      row = find('[data-testid="more-qr"]');
      expect(row).not.toBeNull();
    });
    click(row as unknown as HTMLElement);

    await until(() => {
      expect(find('[data-testid="phone-qr-panel"]')).not.toBeNull();
    });
  });
});
