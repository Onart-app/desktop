/**
 * The launcher's run record as a port: `<data>/run/studio.pid` (JSON `{pid, startedAt, exePath, port}`) is written when
 * the server starts and removed by every orderly stop (`onart down`, the tray, the launcher's `down`) only AFTER the server has
 * exited; a server that died leaves it. So the file alone says nothing during a stop that takes seconds (the listener is closed at
 * once, the process lives on while ComfyUI unloads): the watch asks {@link RunRecordPort.state}, which also looks at the recorded
 * process. A `node:fs` binding plus a {@link ProcessLook}; the decision is {@link recordState}.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isSameProcess, parseStudioRecord } from '@onart/contracts/light';

import { nodeProcessLook } from './process-look.ts';

import type { ProcessFacts, ProcessLook } from './process-look.ts';
import type { RecordState, RunRecordPort } from './ports.ts';

/** The record's file below the data folder (the same name as `apps/server/src/launcher/pid-file.ts`). */
export const runRecordFile = (dataDir: string): string => join(dataDir, 'run', 'studio.pid');

/** What reading the record found: nothing, something unreadable, or the recorded process. */
export type RecordRead =
  | { readonly kind: 'none' }
  | { readonly kind: 'unreadable' }
  | {
      readonly kind: 'record';
      readonly pid: number;
      readonly port: number;
      readonly facts: ProcessFacts;
    };

/**
 * One look at the process a record names: the very process lives (`alive`), or another program has the PID now (`dead`); a look
 * that fails says `alive`.
 */
export const lookAtRecorded = async (
  pid: number,
  recorded: ProcessFacts,
  look: ProcessLook,
): Promise<RecordState> => {
  try {
    const found = await look.describe(pid);
    return found !== undefined && isSameProcess({ pid, ...found }, { pid, ...recorded })
      ? 'alive'
      : 'dead';
  } catch {
    return 'alive';
  }
};

/**
 * The state of a record already read: `absent` without one; `dead` when its PID is gone or belongs to another program now (the
 * recorded start time or image differs); `alive` while the very process lives, and also when the look at it failed or the record
 * cannot be read now, because a restart on a guess would start a second server against a stop that is still under way.
 */
export const recordState = (read: RecordRead, look: ProcessLook): Promise<RecordState> => {
  if (read.kind === 'none') return Promise.resolve('absent');
  if (read.kind === 'unreadable') return Promise.resolve('alive');
  if (!look.alive(read.pid)) return Promise.resolve('dead');
  return lookAtRecorded(read.pid, read.facts, look);
};

/** What a file's text holds: a record, or nothing (the launcher reads a file that is not a record as no record, too). */
const parseRecord = (text: string): RecordRead => {
  const record = parseStudioRecord(text);
  if (record === undefined) return { kind: 'none' };
  const { pid, port, startedAt, exePath } = record;
  return { kind: 'record', pid, port, facts: { startedAt, exePath } };
};

/** The file's text; a missing file is `none`, one that cannot be read now (locked, say) is `unreadable`. */
const readText = (file: string): Promise<string | RecordRead> =>
  readFile(file, 'utf8').catch((error: unknown): RecordRead => ({
    kind: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'unreadable',
  }));

/** Reads the record file: see {@link RecordRead}. */
export const readRunRecord = async (file: string): Promise<RecordRead> => {
  const text = await readText(file);
  return typeof text === 'string' ? parseRecord(text) : text;
};

/** A data folder, or where to read the one in force now: it moves when the studio switches to another folder. */
export type FolderRef = string | (() => string);

/** The folder a {@link FolderRef} names now. */
export const folderNow = (folder: FolderRef): string =>
  typeof folder === 'string' ? folder : folder();

/** The record of the studio whose data folder is `dataDir` (read at each call when it is a function). */
export const fileRunRecord = (
  dataDir: FolderRef,
  look: ProcessLook = nodeProcessLook,
): RunRecordPort => ({
  state: async () => recordState(await readRunRecord(runRecordFile(folderNow(dataDir))), look),
  livePort: async () => {
    const read = await readRunRecord(runRecordFile(folderNow(dataDir)));
    return read.kind === 'record' && (await recordState(read, look)) === 'alive'
      ? read.port
      : undefined;
  },
});
