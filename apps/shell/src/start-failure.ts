/**
 * What an installed app does when it cannot start at all (a data folder it may not write, a broken layout, a command line it
 * refuses): a packaged GUI app has no console, so a message on stderr is a program that simply does not open. The app opens its
 * own window on a page in the shell's look that says «Onart не вдалося запустити.» and why, and leaves when it is closed. Only
 * when no window can be made at all does a native box say it.
 */
import { PRODUCT_NAME } from '@onart/contracts/light';

import { chooseOn, openEarlyWindow } from './early-window.ts';
import { startFailurePage } from './notice-page.ts';
import { applyShellPaths, shellPaths } from './paths.ts';
import { words } from './speech.ts';

import type { AppPort, WindowFactory } from './ports.ts';

/** What the failure page needs. */
export interface StartFailurePorts {
  readonly app: AppPort;
  readonly windows: WindowFactory;
  /** Electron's folders for this short-lived window when nothing has set them yet (`<resources>\boot`). */
  readonly bootDir: string;
  /** The last resort when no window can be made: a native box (`dialog.showErrorBox`). */
  readonly showErrorBox: (title: string, content: string) => void;
}

/** Shows why the app could not start, waits for the window to be closed, then ends the process with `code`. */
export const showStartFailure = async (
  ports: StartFailurePorts,
  message: string,
  code: number,
): Promise<void> => {
  const { app } = ports;
  try {
    try {
      applyShellPaths(app, shellPaths(ports.bootDir));
    } catch {
      // Electron moves its folders only before it is ready; a failure after that finds them set already.
    }
    await app.whenReady();
    await chooseOn(openEarlyWindow(ports.windows), startFailurePage(message), ['quit']);
  } catch {
    // No window can be made at all: the only case a native box is allowed.
    ports.showErrorBox(
      PRODUCT_NAME,
      `${words().noticePage.startFailed(PRODUCT_NAME)}\n\n${message}`,
    );
  }
  app.exit(code);
};
