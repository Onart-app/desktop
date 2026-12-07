/**
 * Autostart: the OS login item behind {@link LoginItemPort}. The
 * decision is made here, in plain TypeScript: a dev run or a test (not packaged) gets no login
 * item at all, so nothing can write the user's registry `Run` key by accident. The OS setting is the source of truth: the shell keeps no copy of it.
 * `electron-ports.ts` binds {@link LoginItemOsPort} to `app.setLoginItemSettings` and nothing else.

 * The default is off (the user has not chosen otherwise): the shell never
 * turns autostart on by itself, only the tray toggle and the settings switch do, when the user picks it.
 */
import { DEFAULT_SERVER_PORT } from '@onart/contracts/light';

import type { LoginItemOsPort, LoginItemPort } from './ports.ts';

/** What the login item is made from. */
export interface LoginItemConfig {
  /** The shell's `--port`; passed on only when it is not the default. */
  readonly port?: number;
}

/**
 * The start arguments of the login entry: none, or `--port <n>` when the shell was given a port
 * other than the default. There is no `--data-dir` any more: the pointer file decides
 * the data folder, so a change of folder needs no new entry. An entry an older build wrote with
 * `--data-dir` does not equal this list, so Windows reads it as off, and switching autostart on
 * rewrites it. The same list is passed to the read and the write, because Windows compares it to
 * find its own entry.
 */
export const loginItemArgs = (config: LoginItemConfig): readonly string[] =>
  config.port !== undefined && config.port !== DEFAULT_SERVER_PORT
    ? ['--port', String(config.port)]
    : [];

/**
 * The login item over `os`, or undefined when the app is not packaged: a dev shell and every test
 * get no autostart, the tray hides the row, and `os` is never called.
 */
export const createLoginItem = (
  os: LoginItemOsPort,
  config: LoginItemConfig,
): LoginItemPort | undefined => {
  if (!os.packaged) return undefined;
  const args = loginItemArgs(config);
  return {
    isEnabled: () => {
      const { openAtLogin, willLaunch } = os.readLogin(args);
      return openAtLogin && willLaunch;
    },
    setEnabled: (enabled) => {
      os.setOpenAtLogin(enabled, args);
    },
  };
};
