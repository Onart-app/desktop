/**
 * Where everything Electron writes goes: one folder under the data
 * dir. Nothing may land in `%APPDATA%` or `%LOCALAPPDATA%`; `app.setPath` runs before `ready`.
 * The single-instance lock follows `userData` (on Windows Electron names its mutex and message
 * window after that folder), so it lives under the data dir too.
 */
import { join } from 'node:path';

import type { AppPort, ShellPathName } from './ports.ts';

/** The folders of one shell, by `app.setPath` name. */
export type ShellPaths = Readonly<Record<ShellPathName, string>>;

/** The shell's folders under `<dataDir>/shell/`. */
export const shellPaths = (dataDir: string): ShellPaths => {
  const root = join(dataDir, 'shell');
  return {
    userData: join(root, 'user-data'),
    sessionData: join(root, 'session-data'),
    crashDumps: join(root, 'crash-dumps'),
    logs: join(root, 'logs'),
  };
};

/** Points all four Electron folders at `paths`. Call before `ready` and before the instance lock. */
export const applyShellPaths = (app: AppPort, paths: ShellPaths): void => {
  for (const name of Object.keys(paths) as ShellPathName[]) app.setPath(name, paths[name]);
};
