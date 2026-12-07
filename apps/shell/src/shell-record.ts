/**
 * The shell's record for the studio's RAM figures: `<data>/run/shell.json` holds this process (Electron's main
 * process) by the facts that tell it apart from a later one that reuses its PID, so the server counts the shell, its renderers,
 * its GPU and utility processes as the studio's own. Written once the shell is up, `null` at an orderly quit; a record of a
 * process that is gone matches nothing. The shape is `ShellRecordSchema` (contracts), the one the server reads.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ShellRecordSchema } from '@onart/contracts/light';

import { nodeProcessLook } from './process-look.ts';
import { folderNow, lookAtRecorded } from './run-record.ts';

import type { FolderRef } from './run-record.ts';
import type { ShellRecord } from '@onart/contracts';
import type { ProcessLook } from './process-look.ts';
import type { DataFolderFilesPort, ShellRecordPort } from './ports.ts';

/** The record's file below the data folder (read by the server's `makeShellRecordFile`). */
export const shellRecordFile = (dataDir: string): string => join(dataDir, 'run', 'shell.json');

/** What the record binding is made of: the files, the look at a process and this process's PID; tests bring their own. */
export interface ShellRecordDeps {
  readonly files: Pick<DataFolderFilesPort, 'makeFolder' | 'writeAtomic'>;
  readonly look?: ProcessLook;
  readonly pid?: number;
  readonly now?: () => Date;
  /** The dev bundle folder this shell runs from, recorded so a later start never prunes it; absent when packaged. */
  readonly bundleDir?: string | undefined;
}

/**
 * The record of the shell whose data folder is `folder` (the one in force at each write when it is a function). A process the look cannot describe is not recorded (nothing says what
 * to match it by); a failed write or look rejects, and the shell logs it and goes on.
 */
export const fileShellRecord = (folder: FolderRef, deps: ShellRecordDeps): ShellRecordPort => {
  const {
    files,
    look = nodeProcessLook,
    pid = process.pid,
    now = () => new Date(),
    bundleDir,
  } = deps;
  let writing: Promise<void> = Promise.resolve();
  // the folder in force at each write: a switch of the data folder clears the old record, moves the folder, then writes the new one
  const save = async (text: string): Promise<void> => {
    const dataDir = folderNow(folder);
    await files.makeFolder(join(dataDir, 'run'));
    await files.writeAtomic(shellRecordFile(dataDir), text);
  };
  const record = async (): Promise<void> => {
    const facts = await look.describe(pid);
    if (facts === undefined) return;
    const written: ShellRecord = {
      pid,
      facts,
      recordedAt: now().toISOString(),
      ...(bundleDir === undefined ? {} : { bundleDir }),
    };
    await save(`${JSON.stringify(written, null, 2)}\n`);
  };
  return {
    write: () => {
      writing = record();
      return writing;
    },
    clear: async () => {
      // a write still under way finishes first, or it would land after the null
      await writing.catch(() => undefined);
      await save('null\n');
    },
  };
};

/**
 * The bundle folder the live shell of `dataDir` runs from, by its record: undefined without a record, without a bundle in it, or
 * when the recorded process is gone or another program has its PID now (judged as the run record is; a look that fails counts
 * as alive, so a bundle in use is never pruned on a guess).
 */
export const liveShellBundle = async (
  dataDir: string,
  look: ProcessLook = nodeProcessLook,
): Promise<string | undefined> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(shellRecordFile(dataDir), 'utf8'));
  } catch {
    return undefined; // no record, or one being rewritten: no shell of this data folder is on record
  }
  const record = ShellRecordSchema.safeParse(parsed);
  if (!record.success || record.data.bundleDir === undefined) return undefined;
  const { pid, facts, bundleDir } = record.data;
  if (!look.alive(pid)) return undefined;
  return (await lookAtRecorded(pid, facts, look)) === 'alive' ? bundleDir : undefined;
};
