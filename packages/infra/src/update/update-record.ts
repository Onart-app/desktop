import { access } from 'node:fs/promises';
import { join } from 'node:path';

import {
  UPDATE_FOLDER,
  UPDATE_KEPT_FILE,
  UPDATE_RECORD_FILE,
  UpdateKeptSchema,
  UpdateRecordSchema,
} from '@onart/contracts';

import { makeJsonRecordFile } from '../engine/json-record-file.ts';

import type { UpdateRecordKeeper } from '@onart/core';
import type { UpdateRecord } from '@onart/contracts';

/** The data folder's updates folder: the installers and the record live there. */
export const updatesFolderOf = (dataDir: string): string => join(dataDir, UPDATE_FOLDER);

/** The update record of a data folder, the one file the first start of a new version reads. */
export interface UpdateRecordFile extends UpdateRecordKeeper {
  /** The record as stored; undefined when no update left one or it is unreadable. */
  read(): Promise<UpdateRecord | undefined>;
  /** Moves the record to `state` (`started` after a clean first start, `failed` after a restore); nothing when there is none. */
  settle(state: UpdateRecord['state']): Promise<void>;
}

/** Whether `file` is there. */
const present = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/**
 * The update record in `<data>\updates\update.json`. `handed` writes it before the studio is stopped for the installer: the version
 * that ran is `from`, and `previous` is the installer of `from` kept as the way back. `keptFor` says whether one is already kept: the
 * installer the update that reached the running version ran, when its file is still there; that pointer is a file of its own
 * (`kept.json`, written when the first start of an update is clean), so a withdrawn record does not take it. Both are records of
 * ours, written atomically.
 */
export const makeUpdateRecord = (dataDir: string): UpdateRecordFile => {
  const folder = updatesFolderOf(dataDir);
  const file = makeJsonRecordFile(join(folder, UPDATE_RECORD_FILE), UpdateRecordSchema);
  const kept = makeJsonRecordFile(join(folder, UPDATE_KEPT_FILE), UpdateKeptSchema);
  return {
    read: () => file.read(),
    keptFor: async (running) => {
      // the pointer outlives a withdrawn record; a record of an update that finished before the pointer existed still names it
      const [pointer, before] = [await kept.read(), await file.read()];
      const named =
        pointer?.version === running
          ? pointer.installer
          : before?.to === running
            ? before.installer
            : undefined;
      return named !== undefined && (await present(join(folder, named))) ? named : null;
    },
    handed: async ({ from, to, installer, previous }) => {
      await file.write({ from, to, state: 'handed', installer, previous });
    },
    withdraw: async () => {
      // only a record still at `handed` is this update's promise: a record of an earlier clean update says where its installer is kept,
      // and one the app window has claimed is under way (its stop ends the act)
      const state = (await file.read())?.state;
      if (state === 'claimed') return false;
      if (state === 'handed') await file.clear();
      return true;
    },
    settle: async (state) => {
      const record = await file.read();
      if (record !== undefined) {
        await file.write({ ...record, state });
        if (state === 'started') {
          await kept.write({ version: record.to, installer: record.installer });
        }
      }
    },
  };
};
