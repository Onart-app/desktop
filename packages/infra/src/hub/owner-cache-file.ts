import { join } from 'node:path';

import { z } from 'zod';

import { readRecord, writeRecord } from './cache-record.ts';

import type { Cached } from '@onart/core';

const OwnersSchema = z.record(z.string(), z.object({ at: z.number(), url: z.string().nullable() }));
type Owners = z.infer<typeof OwnersSchema>;

/**
 * core's `OwnerPictureCache` as one JSON file, `<dir>/owners.json` (`<data>/cache/hub`): the picture address of each owner and when it
 * was asked. Disposable like the other hub caches: a missing or broken file is a miss, a write goes through `.part` and a rename.
 * core bounds the book, so the file stays small.
 */
export function makeOwnerCacheFile(dir: string): {
  read(): Promise<Cached<Owners> | undefined>;
  write(record: Cached<Owners>): Promise<void>;
} {
  const file = join(dir, 'owners.json');
  return {
    read: () => readRecord(file, OwnersSchema),
    write: (record) => writeRecord(file, record),
  };
}
