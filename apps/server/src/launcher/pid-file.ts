import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { parseStudioRecord } from '@onart/contracts';
import { writeAtomic } from '@onart/infra';

import { startLockFile } from './start-lock.ts';

import type { RecordStore, StudioRecord } from './ports.ts';

/**
 * The PID file `<data-dir>/run/studio.pid` (JSON `{ pid, startedAt, exePath, port }`). A
 * missing or unreadable file reads as no record: the launcher then trusts only what answers
 * `/health` and kills nothing. Writes go through a temp file and a rename.
 */
export const pidFileStore = (dataDir: string): RecordStore => {
  const file = join(dataDir, 'run', 'studio.pid');
  return {
    file,
    read: async () => {
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch {
        return undefined;
      }
      return parseStudioRecord(text);
    },
    write: async (record: StudioRecord) => {
      await writeAtomic(file, `${JSON.stringify(record, null, 2)}\n`);
    },
    remove: async () => {
      await rm(file, { force: true });
    },
  };
};

/** The two halves of the run record's move between data folders (see {@link movingRunRecord}). */
export interface RunRecordMove {
  /** Takes this process's record and the start lock out of the folder the studio leaves; another process's record stays. */
  release: (dataDir: string) => Promise<void>;
  /** Writes the record `release` took into the folder the studio serves now, naming the `port` it listens on now; nothing when there was none. */
  claim: (dataDir: string, port: number) => Promise<void>;
}

/**
 * The studio's run record follows the data folder it serves, so `studio down` and `status` of either folder find the truth: the
 * old folder no longer names a live studio, the new one does (same process, same port).
 */
export const movingRunRecord = (pid: number = process.pid): RunRecordMove => {
  let held: StudioRecord | undefined;
  return {
    release: async (dataDir) => {
      const store = pidFileStore(dataDir);
      const record = await store.read();
      held = record?.pid === pid ? record : undefined;
      if (held !== undefined) {
        await store.remove();
      }
      await rm(startLockFile(dataDir), { force: true });
    },
    claim: async (dataDir, port) => {
      if (held !== undefined) {
        await pidFileStore(dataDir).write({ ...held, port });
      }
    },
  };
};

/**
 * The studio moved its port live: the record names the new one, so `studio down` and `status` still find it. Only the
 * record of the process `pid` is touched; another studio's (or none) is left alone.
 */
export const updateRecordedPort = async (
  store: RecordStore,
  pid: number,
  port: number,
): Promise<void> => {
  const record = await store.read();
  if (record?.pid === pid && record.port !== port) {
    await store.write({ ...record, port });
  }
};
