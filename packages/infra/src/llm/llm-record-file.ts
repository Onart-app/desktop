import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { makeJsonRecordFile, ProcessFactsSchema } from '../engine/json-record-file.ts';
import { writeAtomic } from '../files/atomic-file.ts';

import type { LlmRecord, LlmRecordStore } from '@onart/core';

const RecordSchema = z.object({
  pid: z.int().positive(),
  facts: ProcessFactsSchema,
  port: z.int().positive(),
  model: z.string().min(1),
  startedAt: z.string().min(1),
  logOffset: z.int().nonnegative(),
});

const LoadsSchema = z.record(
  z.string(),
  z.object({ loadMs: z.int().nonnegative(), deltaMb: z.int().nonnegative().optional() }),
);

/** The load memory table: the model's installed id → what its last start measured. */
type LoadTable = z.infer<typeof LoadsSchema>;

/**
 * core's `LlmRecordStore`: `file` (`data/run/llm.json`) holds the llama-server this data dir started, written
 * through a temp file and a rename. `clear` writes `null`: the file stays, empty. A missing file, `null`, or a record
 * that does not parse reads as none.
 */
export const makeLlmRecordFile = (file: string): LlmRecordStore =>
  makeJsonRecordFile<LlmRecord>(file, RecordSchema);

/**
 * core's `LlmLoadCache`: the load time and VRAM of each model file, in `data/cache/llm-loads.json`, one
 * table written through a temp file and a rename. A missing, broken or out-of-shape file reads as `{}`.
 */
export const makeLlmLoadFile = (file: string) => ({
  load: async (): Promise<LoadTable> => {
    try {
      const parsed = LoadsSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
      return parsed.success ? parsed.data : {};
    } catch {
      return {};
    }
  },
  save: (records: LoadTable): Promise<void> =>
    writeAtomic(file, `${JSON.stringify(records, null, 2)}\n`),
});
