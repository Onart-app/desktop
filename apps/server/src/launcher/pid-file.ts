import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { parseStudioRecord } from '@onart/contracts';
import { writeAtomic } from '@onart/infra';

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
