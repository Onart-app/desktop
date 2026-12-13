import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';

import type { DataFolderReadPort } from '@onart/contracts/light';

/** A missing path (or a file where a folder was looked for) is an answer; any other failure is not, and is thrown. */
const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/** Whether `kind` of `path` exists: false for a missing path, the error for any other failure. */
const exists = (path: string, kind: 'isDirectory' | 'isFile'): boolean => {
  try {
    return statSync(path)[kind]();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
};

/** The look at this PC's disks an installed `onart` finds the studio's data folder by: it reads, and makes and writes nothing. */
export const nodeDataFolderRead = (): DataFolderReadPort => ({
  home: homedir(),
  readText: (file) => {
    try {
      return readFileSync(file, 'utf8');
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  },
  isFolder: (path) => exists(path, 'isDirectory'),
  isFile: (path) => exists(path, 'isFile'),
});
