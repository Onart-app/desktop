import { ShellRecordSchema } from '@onart/contracts';

import { makeJsonRecordFile } from '../engine/json-record-file.ts';

import type { JsonRecordFile } from '../engine/json-record-file.ts';
import type { ShellRecord } from '@onart/contracts';

/**
 * The record of the user's shell, `data/run/shell.json` (written by the shell, read here): the shell's main process by the facts
 * that tell it apart from a later process that reuses the PID. Written through a temp file and a rename; `clear` writes `null`.
 * A missing file, `null` or a record that does not parse reads as none.
 */
export const makeShellRecordFile = (file: string): JsonRecordFile<ShellRecord> =>
  makeJsonRecordFile(file, ShellRecordSchema);
