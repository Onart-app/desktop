import { z } from 'zod';

import { makeJsonRecordFile } from '../engine/json-record-file.ts';

import type { makeCommandRegistration } from '@onart/core';

/** What core's command registration keeps between starts: the folder it last put on the PATH. */
type RegisteredFolder = Parameters<typeof makeCommandRegistration>[0]['registered'];

const RecordSchema = z.object({ folder: z.string().min(1) });

/**
 * The record of the folder the `onart` command was last put on the user's PATH from: `data/run/command.json`, written through
 * a temp file and a rename. A missing file, or one that does not parse, reads as none.
 */
export const makeCommandRecordFile = (file: string): RegisteredFolder => {
  const record = makeJsonRecordFile(file, RecordSchema);
  return {
    read: async () => (await record.read())?.folder,
    write: (folder) => record.write({ folder }),
  };
};
