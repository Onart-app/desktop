import { stat } from 'node:fs/promises';
import { win32 } from 'node:path';

import { AppError } from '@onart/contracts';

import { launchDetached } from '../loras/folder-opener.ts';

import type { Launch } from '../loras/folder-opener.ts';
import type { FileRevealer } from '@onart/core';

/**
 * core's `FileRevealer` through `explorer.exe /select,<file>`: one argv entry, spawned
 * without a shell (no cmd.exe, so the path is never parsed as a command line). The file must
 * be an existing file at an absolute Windows path. Explorer's exit code is meaningless (it
 * is 1 on success), so it is not read.
 */
export const makeFileRevealer = (launch: Launch = launchDetached): FileRevealer => ({
  reveal: async (path) => {
    const info = win32.isAbsolute(path) ? await stat(path).catch(() => undefined) : undefined;
    if (info?.isFile() !== true) {
      throw new AppError('NOT_FOUND', `The file ${path} does not exist`, { details: { path } });
    }
    launch(win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), [
      `/select,${path}`,
    ]);
  },
});
