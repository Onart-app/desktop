import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** The folder of the app's launcher in a repo at `root`: its source, and its exe once built (the exe is not committed). */
const appLauncherDir = (root: string): string => join(root, 'scripts', 'app-launcher');

/** `Onart.exe` of the repo at `root` (the one shortcut and `onart window open` start it). */
export const appExe = (root: string): string => join(appLauncherDir(root), 'Onart.exe');

/** The `csc.exe` that Windows itself carries (.NET Framework 4), or undefined when it is not there. */
const cscPath = (): string | undefined => {
  const csc = join(
    process.env.WINDIR ?? 'C:/Windows',
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  );
  return existsSync(csc) ? csc : undefined;
};

/**
 * Builds `Onart.exe` beside `Onart.cs` with Windows' own C# compiler: a GUI-subsystem exe with the dev copy's icon
 * (`apps/web/public/icons/dev/app.ico`) and the version info «Onart Dev» (set in the source). No SDK and no dependency. Returns the exe's
 * path; throws when the compiler is missing or the compile fails. `out` is only for a test that builds beside a sandbox.
 */
export const buildAppLauncher = (root: string, out: string = appExe(root)): string => {
  const csc = cscPath();
  if (csc === undefined)
    throw new Error('csc.exe of Windows is missing: the app launcher is built on Windows');
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/optimize+',
      '/reference:System.Windows.Forms.dll',
      `/win32icon:${join(root, 'apps', 'web', 'public', 'icons', 'dev', 'app.ico')}`,
      `/out:${out}`,
      join(appLauncherDir(root), 'Onart.cs'),
    ],
    { stdio: 'inherit' },
  );
  return out;
};
