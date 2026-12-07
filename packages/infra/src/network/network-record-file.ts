import { readFile } from 'node:fs/promises';

import { NetworkNoticeSchema } from '@onart/contracts';
import { MAX_KNOWN_NETWORKS } from '@onart/core';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { NetworkRecord, NetworkRecordStore } from '@onart/core';

const RecordSchema = z.object({
  known: z
    .array(z.object({ name: z.string().min(1), gateway: z.string().min(1) }))
    .max(MAX_KNOWN_NETWORKS),
  notice: NetworkNoticeSchema.optional(),
});

/**
 * The networks record as a JSON file (`<data>/networks.json`, written atomically). No file reads as no record (a studio that
 * never kept one); an unreadable or foreign file reads as an empty record: the studio then treats the network as new, which
 * closes access when no password guards it.
 */
export const makeNetworkRecordFile = (file: string): NetworkRecordStore => ({
  read: async (): Promise<NetworkRecord | undefined> => {
    try {
      return RecordSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return undefined;
      }
      // a file that is not ours: the safe reading is "nothing is known"
      return { known: [] };
    }
  },
  write: (record) => writeAtomic(file, `${JSON.stringify(record, null, 2)}\n`),
});
