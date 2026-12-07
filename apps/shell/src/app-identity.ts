/**
 * The shell's identity: which copy of Onart this is, and its Windows taskbar identity. An installed app is the stable copy: it takes
 * the id the installer's Start-menu link carries, so the link and the window are one taskbar button. A shell run from the repository
 * is the dev copy: its own name («Onart Dev»), icon set and id, so its button never joins the stable copy's. A dev shell started by
 * `Onart.exe` takes the dev id and relaunches through that exe with the same arguments, so a pin on its button starts the app the way
 * its shortcut does. Any other dev shell (an agent's instance, a run from a script) keeps Electron's own id and never joins a button.
 */
import { DEV_APP_ID, DEV_PRODUCT_NAME, PRODUCT_APP_ID, PRODUCT_NAME } from '@onart/contracts/light';

import type { AppPort } from './ports.ts';

/** The environment variable `Onart.exe` sets for the shell it starts: the exe's own path. */
export const APP_EXE_ENV = 'ONART_APP_EXE';

/** Whether this shell is the dev copy; set once at start, before any window or page is made. */
let devCopy = false;

/** Marks this shell as the dev copy (run from the repository, not packaged) or the stable one. */
export const setDevCopy = (dev: boolean): void => {
  devCopy = dev;
};

/** Whether this shell is the dev copy. */
export const isDevCopy = (): boolean => devCopy;

/** The name of this copy as the user reads it: the window's title and the tray's tooltip. */
export const copyName = (): string => (devCopy ? DEV_PRODUCT_NAME : PRODUCT_NAME);

/** What the taskbar needs to treat a window as the app: its id and the command that starts it again. */
export interface TaskbarIdentity {
  readonly appId: string;
  readonly relaunchCommand: string;
  readonly relaunchDisplayName: string;
}

/** The flags of the user's own window that a relaunch keeps. */
const KEPT_FLAGS: readonly string[] = ['--data-dir', '--agent-port'];

const quoted = (text: string): string => `"${text.replaceAll('"', '')}"`;

/**
 * The identity of the user's dev window started by `Onart.exe` at `exe`, with the flags it was given in `argv`; undefined without
 * the exe or for an agent's instance (which keeps Electron's id).
 */
export const exeIdentity = (
  exe: string | undefined,
  argv: readonly string[],
): TaskbarIdentity | undefined => {
  if (exe === undefined || exe === '' || argv.some((flag) => flag.startsWith('--instance'))) {
    return undefined;
  }
  const kept = argv.flatMap((flag, i) =>
    KEPT_FLAGS.includes(flag) && argv[i + 1] !== undefined ? [flag, quoted(argv[i + 1] ?? '')] : [],
  );
  return {
    appId: DEV_APP_ID,
    relaunchCommand: [quoted(exe), ...kept].join(' '),
    relaunchDisplayName: DEV_PRODUCT_NAME,
  };
};

/** Sets the app id on the process: the installed app's {@link PRODUCT_APP_ID}, or the dev id when started by `Onart.exe` (`exe` is its identity). Call before the first window. */
export const applyAppIdentity = (app: AppPort, packaged: boolean, exe?: TaskbarIdentity): void => {
  if (packaged) app.setAppUserModelId(PRODUCT_APP_ID);
  else if (exe !== undefined) app.setAppUserModelId(exe.appId);
};
