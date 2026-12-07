import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { buildAppLauncher } from './app-launcher/build.ts';

/**
 * Builds the two launchers with the C# compiler Windows itself carries (`csc.exe` of .NET Framework 4): no SDK and no dependency.
 * `apps/cli/launcher/onart.exe` from `Onart.cs` there (run it after a change to the source: `node scripts/build-launcher.ts`,
 * and commit both files; the exe is the command the studio puts on the user's PATH, so a build that differs from the source is a
 * fault), and `scripts/app-launcher/Onart.exe`, the app's own start (not committed, rebuilt after a change to
 * its source). `node scripts/build-launcher.ts app` builds the second alone.
 */
if (process.argv[2] !== 'app') {
  const windows = process.env.WINDIR ?? 'C:/Windows';
  const csc = join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!existsSync(csc)) {
    throw new Error(`${csc} is missing: the launcher is built on Windows`);
  }
  const launcher = join(import.meta.dirname, '..', 'apps', 'cli', 'launcher');
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:exe',
      '/optimize+',
      `/out:${join(launcher, 'onart.exe')}`,
      join(launcher, 'Onart.cs'),
    ],
    { stdio: 'inherit' },
  );
}
buildAppLauncher(join(import.meta.dirname, '..'));
