/**
 * The window for a page shown before the studio window exists: a start that failed before the shell knew its data folder, or a
 * data folder that cannot be used. It is a small frameless window with no preload and no bridge, owned like the studio window
 * (`window-owner.ts`), so its page has the shell's one look and its buttons the same links. Closing it is leaving.
 */
import { copyName } from './app-identity.ts';
import { pageWebPreferences } from './guards.ts';
import { SILENT_LOG } from './shell-log.ts';
import { WINDOW_BACKGROUND } from './window-controls.ts';
import { createWindowOwner } from './window-owner.ts';

import type { ShellPage, WindowFactory } from './ports.ts';
import type { ShellLog } from './shell-log.ts';
import type { PageAction } from './shell-page.ts';
import type { WindowOwner } from './window-owner.ts';

/** An early window and the moment the user closes it. */
export interface EarlyWindow {
  readonly owner: WindowOwner;
  /** Resolves when the user closes the window. */
  readonly closed: Promise<void>;
}

/** Opens the early window (shown at once); the page comes with {@link chooseOn}. */
export const openEarlyWindow = (
  windows: WindowFactory,
  log: ShellLog = SILENT_LOG,
): EarlyWindow => {
  const window = windows.create({
    title: copyName(),
    width: 760,
    height: 480,
    frameless: true,
    backgroundColor: WINDOW_BACKGROUND,
    webPreferences: pageWebPreferences(),
  });
  // Its page goes nowhere: every navigation is refused (the owner still hears a button's link) and no window opens.
  window.onNavigate((_url, prevent) => {
    prevent();
  });
  window.onWindowOpen(() => ({ action: 'deny' }));
  const closed = new Promise<void>((resolve) => {
    window.onClose(() => {
      resolve();
    });
  });
  return { owner: createWindowOwner({ window, log }), closed };
};

/**
 * Shows `page` and waits for one of its buttons: the answer is the action asked for, or `quit` when the user closes the window.
 * `actions` are the buttons the page has.
 */
export const chooseOn = (
  early: EarlyWindow,
  page: ShellPage,
  actions: readonly PageAction[],
): Promise<PageAction> =>
  new Promise((resolve) => {
    void early.closed.then(() => {
      resolve('quit');
    });
    void early.owner.showPage(
      page,
      Object.fromEntries(
        actions.map((action) => [
          action,
          () => {
            resolve(action);
          },
        ]),
      ),
    );
  });
