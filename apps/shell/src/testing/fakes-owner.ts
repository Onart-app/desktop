/**
 * The owner of a fake studio window, for the tests of what goes into it (the tray, the watch, the questions): a real
 * `createWindowOwner` over `fakeWindow`, so the buttons of a page are pressed with `press` the way the window's navigation
 * hears them. Only test files import this file.
 */
import { stopConfirmer } from '../busy-warning.ts';
import { createSaveTally } from '../downloads.ts';
import { WATCH_POLL_MS } from '../server-watch.ts';
import { actionUrl } from '../shell-page.ts';
import { createWindowOwner } from '../window-owner.ts';

import { lastPageOf } from './fakes-window.ts';

import type { ConfirmStop } from '../busy-warning.ts';
import type { SaveTally } from '../downloads.ts';
import type { PageAction } from '../shell-page.ts';
import type { WindowOwner } from '../window-owner.ts';
import type { FakeShell } from './fakes.ts';
import type { FakeWindow } from './fakes-window.ts';

/** The studio's origin in tests. */
export const FAKE_ORIGIN = 'http://127.0.0.1:9240';

/** The owner, its window and what a test needs to drive a page. */
export interface FakeOwner {
  readonly owner: WindowOwner;
  readonly window: FakeWindow;
  /** The warning the tray and the watch use, over the fake API and the owner's questions. */
  readonly confirm: ConfirmStop;
  /** The saves in flight the warning counts. */
  readonly saves: SaveTally;
  /** The user presses the button `action` of the page showing; true when the window cancelled that navigation. */
  readonly press: (action: PageAction) => boolean;
  /** The page the window loaded last, decoded. */
  readonly lastPage: () => string;
}

/** An owner on a window made by the fakes' factory, so `fake.windows.created` holds it. */
export const fakeOwner = (fake: FakeShell): FakeOwner => {
  const window = fake.windows.create({
    title: 'Onart',
    width: 1440,
    height: 900,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  }) as FakeWindow;
  const owner = createWindowOwner({
    window,
    log: fake.log,
    studio: {
      origin: () => FAKE_ORIGIN,
      hmr: false,
      health: fake.health,
      clock: fake.clock,
      retryMs: WATCH_POLL_MS,
    },
  });
  const saves = createSaveTally();
  return {
    owner,
    window,
    saves,
    confirm: stopConfirmer({ api: fake.api, ask: owner.ask, saves }),
    press: (action) => window.navigateTo(actionUrl(action)),
    lastPage: () => lastPageOf(window),
  };
};
