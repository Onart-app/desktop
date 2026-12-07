import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setPage } from '../testing/dom-fixture.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  cleanupApps,
  gear,
  onPage,
  openApp,
  setWidth,
  settingsReady,
  studioReady,
} from './settings-harness.ts';

import type { WindowAction, WindowState } from '../shared/lib/index.ts';

// The top bar in the Electron shell: the window's own buttons after the gear, and the bar as the drag region.

beforeEach(() => {
  stubScrollArea();
  setWidth(1440);
});
afterEach(() => {
  cleanupApps();
  Reflect.deleteProperty(window, 'onartShell');
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

/** Exposes a shell bridge that records the window calls; `state` is what `getWindowState` answers first. */
function installBridge(state: WindowState = { maximized: false }) {
  const seen = {
    actions: [] as WindowAction[],
    listener: undefined as ((state: WindowState) => void) | undefined,
    stopped: 0,
  };
  Reflect.set(window, 'onartShell', {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
    windowAction: (action: WindowAction) => {
      seen.actions.push(action);
      return Promise.resolve({ ok: true });
    },
    getWindowState: () => Promise.resolve(state),
    onWindowState: (listener: (state: WindowState) => void) => {
      seen.listener = listener;
      return () => {
        seen.stopped += 1;
      };
    },
  });
  return seen;
}

const controls = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-testid="window-controls"] button'),
];

describe('the top bar in the shell', () => {
  it('the window buttons ask the shell for each action', async () => {
    const seen = installBridge();
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);

    for (const one of controls()) {
      click(one);
    }

    expect(seen.actions).toEqual(['minimize', 'toggle-maximize', 'close']);
  });

  it('keeps the window buttons live with the settings open: only what lies under the bar is blocked', async () => {
    const seen = installBridge();
    const m = await openApp('/', fakeSettingsStudio());
    await studioReady(m);

    click(gear());
    await settingsReady();

    const bar = onPage('.c-top-bar');
    expect(bar.closest('[inert]'), 'the bar is not inert').toBeNull();
    expect(onPage('.p-studio__main').closest('[inert]'), 'what lies under it is').not.toBeNull();
    for (const one of controls()) {
      click(one);
    }
    expect(seen.actions).toEqual(['minimize', 'toggle-maximize', 'close']);
  });
});
