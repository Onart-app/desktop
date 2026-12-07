import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { LOG_ROTATE_BYTES } from '@onart/infra';
import { pino } from 'pino';

import type { Logger, LoggerOptions } from 'pino';

/** The root logger and the way to release its file. */
export interface StudioLogs {
  /** Take a child per module: `logs.logger.child({ module: 'http' })`. */
  readonly logger: Logger;
  /** The JSON-lines file every line goes to. */
  readonly file: string;
  close(): Promise<void>;
}

/** How many rotated `studio-<stamp>.log` files stay (the newest ones; `pruneRotatedLogs` removes the rest). */
const ROTATED_LOGS_KEPT = 3;

/** The names of the rotated copies of `file` (`<name>-<stamp>.log`), oldest first (the stamp sorts by time); none when the folder is gone. */
const rotatedCopies = (file: string): string[] => {
  const stem = basename(file).replace(/\.log$/, '');
  const rotated = new RegExp(`^${stem}-\\d{8}T\\d{6}Z\\.log$`);
  try {
    return readdirSync(dirname(file), { withFileTypes: true })
      .filter((one) => one.isFile() && rotated.test(one.name))
      .map((one) => one.name)
      .sort();
  } catch {
    return []; // no folder, no copies
  }
};

/**
 * Renames `file` to `<name>-<UTC timestamp>.log` next to it when it is over `maxBytes`, so
 * the next open starts a new one. Returns the new path, or undefined when no rotation was
 * needed or it could not be done: a log another program holds without share-delete stays and is
 * appended to, the studio still starts.
 */
export const rotateLog = (
  file: string,
  maxBytes = LOG_ROTATE_BYTES,
  now: Date = new Date(),
): string | undefined => {
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return undefined; // no log yet
  }
  if (size <= maxBytes) {
    return undefined;
  }
  // a run can rotate twice inside one second: the stamp is at least one second past the newest copy, so the new copy is
  // never older than the ones there (the prune would remove it) and none is replaced
  const newest = rotatedCopies(file)
    .at(-1)
    ?.match(/-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.log$/);
  const after =
    newest === null || newest === undefined
      ? 0
      : Date.UTC(
          Number(newest[1]),
          Number(newest[2]) - 1,
          Number(newest[3]),
          Number(newest[4]),
          Number(newest[5]),
          Number(newest[6]),
        ) + 1000;
  const stamp = new Date(Math.max(now.getTime(), after))
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const rotated = file.replace(/\.log$/, `-${stamp}.log`);
  try {
    renameSync(file, rotated);
  } catch {
    return undefined; // held by another program: keep appending, a start must not fail over a log
  }
  return rotated;
};

/**
 * Removes the rotated copies of `file` (`<name>-<stamp>.log`) but the newest `keep` (the stamp sorts by time). A copy that
 * cannot be removed stays for the next start.
 */
export const pruneRotatedLogs = (file: string, keep = ROTATED_LOGS_KEPT): void => {
  for (const name of rotatedCopies(file).reverse().slice(keep)) {
    try {
      rmSync(join(dirname(file), name));
    } catch {
      // held or already gone: the next start prunes it again
    }
  }
};

/** How every studio log writes its lines: JSON, ISO time, level names (the studio's and the anonymous session's alike). */
const logOptions = (level: string): LoggerOptions => ({
  level,
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
});

/**
 * Opens `<data-dir>/logs/studio.log` (JSON lines, ISO time, level names) for the pino root
 * logger. Writes are synchronous: a studio's log volume is small, and a crash keeps every
 * line. A file over 10 MB is first renamed with a UTC timestamp (`rotateLog`); the newest three rotated
 * files stay (`pruneRotatedLogs`).
 */
export const openLogs = (
  dataDir: string,
  level = 'info',
  maxBytes = LOG_ROTATE_BYTES,
): StudioLogs => {
  const file = join(dataDir, 'logs', 'studio.log');
  mkdirSync(dirname(file), { recursive: true });
  rotateLog(file, maxBytes);
  pruneRotatedLogs(file);
  const openFile = (): ReturnType<typeof pino.destination> =>
    pino.destination({ dest: file, mkdir: true, sync: true });
  let destination = openFile();
  let size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  // An answer still being sent when a folder is left (the one that asked for the switch) logs after the file is closed: that
  // line has nowhere to go and is dropped, where a closed file would throw into the answer.
  let open = true;
  /** The line that takes the log past its bound has been written: the next ones go to a new file, none is lost. */
  const rotateRunning = (): void => {
    size = 0; // moved or not, the next look is a whole bound away
    if (rotateLog(file, 0) === undefined) {
      return; // held by another program: keep appending
    }
    const older = destination;
    destination = openFile();
    older.end();
    pruneRotatedLogs(file);
  };
  const logger = pino(logOptions(level), {
    write: (line: string): void => {
      if (!open) {
        return;
      }
      destination.write(line);
      size += Buffer.byteLength(line);
      if (size > maxBytes) {
        rotateRunning();
      }
    },
  });
  return {
    logger,
    file,
    close: () =>
      new Promise((resolve) => {
        open = false;
        destination.once('close', () => {
          resolve();
        });
        destination.end();
      }),
  };
};
