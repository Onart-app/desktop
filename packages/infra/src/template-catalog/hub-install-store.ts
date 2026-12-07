import { readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { HubInstallSchema, ModelIdSchema, parseStored } from '@onart/contracts';

import { sweepParts, writeAtomic } from '../files/atomic-file.ts';

import type { RenameCalls } from '../files/rename-retrying.ts';
import type { HubInstall } from '@onart/contracts';
import type { HubInstallStore } from '@onart/core';

/** What `makeHubInstallStore` is built from. */
export interface HubInstallStoreOptions {
  /** The folder the records live in (ours: `<data>/catalog/installs`), one `<model id>.json` each. */
  readonly dir: string;
  /** What a test replaces: the OS calls of the rename that puts a staged record in place. */
  readonly calls?: RenameCalls;
}

const unlinkQuietly = (file: string): Promise<void> => unlink(file).catch(() => undefined); // our own staged or ended record; a staged one that stays is swept by the next read

/** The record in `file`, or `undefined` when it is missing, is no JSON or is no record: one bad file never hides the others. */
async function readRecord(file: string): Promise<HubInstall | undefined> {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) {
    return undefined;
  }
  try {
    const parsed = parseStored(HubInstallSchema, JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined; // not JSON: a file someone edited
  }
}

/**
 * The records of the Hugging Face checkpoints the studio installed, one file per model id under `dir`. A write goes through
 * {@link writeAtomic}, so a failure leaves the old record or none; the `.part` files a dead process left are swept at the next read.
 */
export function makeHubInstallStore(options: HubInstallStoreOptions): HubInstallStore {
  const { dir, calls } = options;
  const fileOf = (id: string): string => join(dir, `${ModelIdSchema.parse(id)}.json`);
  return {
    async read() {
      await sweepParts(dir);
      const names = await readdir(dir).catch(() => [] as string[]); // no folder yet: nothing was ever installed
      const records = await Promise.all(
        names.filter((name) => name.endsWith('.json')).map((name) => readRecord(join(dir, name))),
      );
      return records.flatMap((record) => (record === undefined ? [] : [record]));
    },
    put: (id, record) => writeAtomic(fileOf(id), JSON.stringify(record), calls),
    remove: (id) => unlinkQuietly(fileOf(id)),
  };
}
