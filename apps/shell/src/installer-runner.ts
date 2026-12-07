import { spawn } from 'node:child_process';

import type { InstallerPort } from './ports.ts';

/**
 * Starts an installer as a hidden, detached child with no pipes and lets go of it: it outlives this process, which exits right after
 * (the installer replaces the files this process runs from). The call resolves when the child has started, and rejects when the system
 * cannot start it. It starts only the file it is given; the caller names a file in the updates folder, never one the page sent.
 */
export const nodeInstallerRunner = (): InstallerPort => ({
  start: (file, args) =>
    new Promise<void>((resolve, reject) => {
      const child = spawn(file, [...args], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    }),
});
