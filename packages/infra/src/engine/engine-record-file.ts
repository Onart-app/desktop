import { z } from 'zod';

import { makeJsonRecordFile, ProcessFactsSchema } from './json-record-file.ts';

import type { EngineRecord, EngineRecordStore } from '@onart/core';

const RecordSchema = z.object({
  port: z.int().positive(),
  launcher: ProcessFactsSchema,
  interpreter: ProcessFactsSchema,
  recordedAt: z.string().min(1),
});

/**
 * The real `EngineRecordStore`: `data/run/engine.json`, written through a temp file and a
 * rename. `clear` writes `null` — the file is ours, but nothing is ever deleted. A missing
 * file, `null` or a record that does not parse reads as none (the port scan still finds a
 * stale engine of ours by its exe and argv).
 */
export const makeEngineRecordFile = (file: string): EngineRecordStore =>
  makeJsonRecordFile<EngineRecord>(file, RecordSchema);
