import { readFile } from 'node:fs/promises';

import { Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { HashRecord, LoraHashCache } from '@onart/core';

const CacheFileSchema = z.object({
  version: z.literal(1),
  files: z.record(
    z.string(),
    z.object({ sizeBytes: z.int().nonnegative(), mtimeMs: z.number(), sha256: Sha256Schema }),
  ),
});

/**
 * core's `LoraHashCache` in one JSON file (`data/cache/loras.json`): `{ version: 1, files }`
 * keyed by lower-cased path. A missing or unreadable file is an empty cache — it only saves
 * re-hashing. Saves are written one at a time, in the order they were made (through a temp name, the rename retried
 * while a scanner holds the file), so the file always ends with the last one: callers save without waiting (a download's
 * hand-in, a background hash) and a purge's save that forgets a file must not be overwritten by an older one, nor refused
 * by a rename racing another.
 */
export const makeLoraHashFile = (file: string): LoraHashCache => {
  let writing: Promise<unknown> = Promise.resolve();
  return {
    load: async () => {
      const text = await readFile(file, 'utf8').catch(() => undefined);
      if (text === undefined) {
        return {};
      }
      try {
        const parsed = CacheFileSchema.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data.files : {};
      } catch {
        return {};
      }
    },
    save: (records: Readonly<Record<string, HashRecord>>) => {
      const text = JSON.stringify({ version: 1, files: records }, null, 1);
      const saved = writing.then(() => writeAtomic(file, text));
      writing = saved.catch(() => undefined); // the caller hears of its own failure; the next save still runs
      return saved;
    },
  };
};
