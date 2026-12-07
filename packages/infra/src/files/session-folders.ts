import { lstat, readdir, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

import { AppError } from '@onart/contracts';
import { ANONYMOUS_FOLDER, TRASH_FOLDER } from '@onart/core';

import type { WorkspaceId } from '@onart/contracts';
import type { SessionFolders } from '@onart/core';

const notFound = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

const refused = (path: string, why: string): AppError =>
  new AppError(
    'INTERNAL',
    `The anonymous session's folder ${path} ${why}; nothing was removed there`,
    {
      details: { path },
    },
  );

/** The folder of one anonymous session: `<dataDir>/anonymous/<workspaceId>`. */
const sessionDir = (dataDir: string, workspaceId: WorkspaceId): string =>
  join(resolve(dataDir, ANONYMOUS_FOLDER), workspaceId);

/**
 * core's `SessionFolders` under `<dataDir>/anonymous/`. `removeAll` removes every entry of that folder and
 * nothing else: the folder must be a real folder (not a link elsewhere), each entry must resolve under it, and `rm` unlinks a
 * link inside instead of following it.
 */
export const makeSessionFolders = (dataDir: string): SessionFolders => {
  const root = resolve(dataDir, ANONYMOUS_FOLDER);
  return {
    framesRoot: (workspaceId) => join(sessionDir(dataDir, workspaceId), 'frames'),
    previewsRoot: (workspaceId) => join(sessionDir(dataDir, workspaceId), 'previews'),
    dragRoot: (workspaceId) => join(sessionDir(dataDir, workspaceId), 'drag'),
    trashRoot: (workspaceId) => join(sessionDir(dataDir, workspaceId), TRASH_FOLDER),
    removeAll: async () => {
      try {
        if (!(await lstat(root)).isDirectory()) {
          throw refused(root, 'is a link or a file, not a folder');
        }
      } catch (error) {
        if (notFound(error)) {
          return 0;
        }
        throw error;
      }
      const names = await readdir(root);
      for (const name of names) {
        const path = resolve(root, name);
        if (!path.startsWith(`${root}${sep}`)) {
          throw refused(path, 'lies outside it');
        }
        await rm(path, { recursive: true, force: true, maxRetries: 3 });
      }
      return names.length;
    },
  };
};
