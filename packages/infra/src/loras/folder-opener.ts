import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import type { FolderOpener } from '@onart/core';

/** Starts a detached program; tests pass a recorder so no window ever opens. */
export type Launch = (command: string, args: readonly string[]) => void;

/** The real launcher: a detached child with no console, never awaited. */
export const launchDetached: Launch = (command, args) => {
  const child = spawn(command, [...args], { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
};

/**
 * core's `FolderOpener` through `explorer.exe <folder>` (the folder is one argv entry: no
 * shell, no cmd.exe). The folder must exist: the studio never creates one in a model root.
 * Explorer's own exit code is meaningless, so it is not read.
 */
export const makeFolderOpener = (launch: Launch = launchDetached): FolderOpener => ({
  open: async (path) => {
    const info = await stat(path).catch(() => undefined);
    if (info?.isDirectory() !== true) {
      throw new AppError('NOT_FOUND', `The folder ${path} does not exist`, { details: { path } });
    }
    launch(join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), [path]);
  },
});
