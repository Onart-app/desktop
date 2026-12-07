import { z } from 'zod';

import { makeJsonRecordFile, ProcessFactsSchema } from '../engine/json-record-file.ts';

import type { McpRecordStore } from '@onart/core';

const RecordSchema = z.object({
  pid: z.int().positive(),
  facts: ProcessFactsSchema,
  port: z.int().positive(),
  startedAt: z.string().min(1),
});

/**
 * core's `McpRecordStore`: `data/run/mcp.json`, the MCP server this data dir started, written through a temp file
 * and a rename. `clear` writes `null`: the file stays, empty. A missing file, `null`, or a record that does not parse reads as none.
 */
export const makeMcpRecordFile = (file: string): McpRecordStore =>
  makeJsonRecordFile(file, RecordSchema);
