import { isRecordedProcess } from './launcher.ts';

import type { RecordStore } from './ports.ts';
import type { ProcessInfo } from '@onart/core';

/**
 * The port the launcher should talk to. Normally the configured one; but after the user changes
 * `network.port` the running server still holds the old port until it restarts, so a live process
 * the PID file records wins: `down` then asks the server that really runs, not an empty port.
 * A stale record (dead PID, or a PID reused by another program) is ignored.
 */
export const effectivePort = async (deps: {
  readonly configured: number;
  readonly records: Pick<RecordStore, 'read'>;
  readonly processes: Pick<ProcessInfo, 'describe'>;
  readonly isAlive: (pid: number) => boolean;
}): Promise<number> => {
  const record = await deps.records.read();
  if (record === undefined || record.port === deps.configured || !deps.isAlive(record.pid)) {
    return deps.configured;
  }
  return isRecordedProcess(record, await deps.processes.describe(record.pid))
    ? record.port
    : deps.configured;
};
