import { renameSync } from 'node:fs';
import { rename as fsRename } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

/** Codes of a rename that a scanner's lock can cause (Defender holds new files); any other code is final. */
const BUSY_CODES: ReadonlySet<string> = new Set(['EBUSY', 'EPERM']);
const RENAME_ATTEMPTS = 5;
const RENAME_DELAY_MS = 100;

/** The calls a busy rename makes; a test hands a rename that fails busy and a pause that does not wait. */
export interface RenameCalls {
  readonly rename?: (from: string, to: string) => Promise<void>;
  readonly pause?: (ms: number) => Promise<unknown>;
}

/** Runs `act`, trying again briefly on EBUSY / EPERM; any other error, or the last busy one, is thrown. */
export async function retryingBusy(
  act: () => Promise<void>,
  pause: NonNullable<RenameCalls['pause']> = sleep,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await act();
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!BUSY_CODES.has(code) || attempt >= RENAME_ATTEMPTS) {
        throw error;
      }
      await pause(RENAME_DELAY_MS * attempt);
    }
  }
}

/** Renames `from` to `to`, retrying briefly on EBUSY / EPERM; any other error, or the last busy one, is thrown. */
export function renameRetrying(from: string, to: string, calls: RenameCalls = {}): Promise<void> {
  const { rename = fsRename, pause } = calls;
  return retryingBusy(() => rename(from, to), pause);
}

/** Blocks this thread for `ms`. */
const pauseSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** {@link renameRetrying} for the one caller that cannot await, the database's copy in the synchronous open at the start: it blocks between tries. */
export function renameRetryingSync(
  from: string,
  to: string,
  { rename = renameSync, pause = pauseSync } = {},
): void {
  for (let attempt = 1; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!BUSY_CODES.has(code) || attempt >= RENAME_ATTEMPTS) {
        throw error;
      }
      pause(RENAME_DELAY_MS * attempt);
    }
  }
}
