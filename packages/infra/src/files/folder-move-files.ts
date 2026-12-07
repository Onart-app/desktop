import { readdir, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { FolderMoveKindSchema } from '@onart/contracts';
import { z } from 'zod';

import { makeJsonRecordFile } from '../engine/json-record-file.ts';

import type { FolderDisk, MoveJournal } from '@onart/core';

const JournalSchema = z.object({
  kind: FolderMoveKindSchema,
  from: z.string().min(1),
  to: z.string().min(1),
  phase: z.enum(['filling', 'switched']),
});

/**
 * The folder move's journal (`data\run\folder-move.json`), one record replaced atomically: written before the first copy and when the
 * folder in force switched, ended once the old folder is cleared. A file that is not a journal reads as none.
 */
export const makeMoveJournal = (file: string): MoveJournal =>
  makeJsonRecordFile(file, JournalSchema);

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error ? String(error.code) : undefined;

/** Removes `folder` and the folders below it that hold no file, bottom up; a folder with a file in it stays. */
const pruneFolders = async (folder: string): Promise<boolean> => {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => undefined);
  if (entries === undefined) {
    return false;
  }
  let empty = true;
  for (const entry of entries) {
    const gone = entry.isDirectory() && (await pruneFolders(join(folder, entry.name)));
    empty = empty && gone;
  }
  if (!empty) {
    return false;
  }
  await rmdir(folder);
  return true;
};

/** core's `FolderDisk` over node:fs: the only deletes of a folder move's clear. */
export const makeFolderDisk = (): FolderDisk => ({
  remove: async (path) => {
    await unlink(path).catch((error: unknown) => {
      if (codeOf(error) !== 'ENOENT') {
        throw error;
      }
    });
  },
  removeEmptyFolders: async (root) => {
    await pruneFolders(root);
  },
  removeFolder: async (folder) => {
    await rmdir(folder).catch((error: unknown) => {
      // a folder that holds anything, or is gone already, stays as it is
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(codeOf(error) ?? '')) {
        throw error;
      }
    });
  },
});
