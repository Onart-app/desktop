import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { ZodType } from 'zod';

/** A process as `ProcessInfo.describe` reports it: what a record stores to find the same process again. */
export const ProcessFactsSchema = z.object({
  pid: z.int().positive(),
  parentPid: z.int().nonnegative(),
  exePath: z.string().nullable(),
  commandLine: z.string().nullable(),
  startedAt: z.string().min(1),
});

/** A record file: read what was written, write a record, clear it. */
export interface JsonRecordFile<T> {
  read(): Promise<T | undefined>;
  write(record: T): Promise<void>;
  clear(): Promise<void>;
}

const writeJson = (file: string, value: unknown): Promise<void> =>
  writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

/**
 * A one-record JSON file under `data/run/` (`engine.json`, `llm.json`), written through a temp file and a rename.
 * `clear` writes `null`: the file is ours, but nothing is ever deleted. A missing file, `null` or a record that
 * does not match `schema` reads as none.
 */
export const makeJsonRecordFile = <T>(file: string, schema: ZodType<T>): JsonRecordFile<T> => ({
  read: async () => {
    try {
      const parsed = schema.safeParse(JSON.parse(await readFile(file, 'utf8')));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  },
  write: (record) => writeJson(file, record),
  clear: () => writeJson(file, null),
});
