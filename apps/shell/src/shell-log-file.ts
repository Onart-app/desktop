/**
 * The shell log's file: the real {@link LogFilePort}. Rotated like `studio.log`: a file over 10 MB is renamed to `main-<UTC timestamp>.log` when the log opens
 * and again whenever a line takes it past the bound while the shell runs, and the newest three rotated files stay. Writes are synchronous: the volume is small and a crash keeps every line.
 */
import { appendFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { LogFilePort } from './shell-log.ts';

/** The log is rotated at open when it is larger than this. */
const LOG_ROTATE_BYTES = 10 * 1024 * 1024;

/** `20261019T123005Z`: the UTC time to the second, without separators. */
const utcStamp = (now: Date): string =>
  now.toISOString().slice(0, 19).replaceAll(/[-:]/g, '') + 'Z';

/** The size of `file` in bytes; 0 when there is none yet. */
const sizeOf = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

/**
 * Renames `file` to `<name>-<UTC timestamp>.log` beside it when it is over `maxBytes`. Returns the new
 * path, or undefined when no rotation was needed (no file, or small enough).
 */
export const rotateLog = (
  file: string,
  maxBytes = LOG_ROTATE_BYTES,
  now: Date = new Date(),
): string | undefined => {
  if (sizeOf(file) <= maxBytes) return undefined;
  // a run can rotate twice inside one second: the stamp is at least a second past the newest copy, so none is replaced and the
  // new one is never older than those the prune keeps
  const newest = rotatedCopies(file)
    .at(-1)
    ?.match(/-(\d{8})T(\d{6})Z\.log$/);
  const after =
    newest === null || newest === undefined
      ? 0
      : Date.parse(
          (newest[1] ?? '').replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') +
            'T' +
            (newest[2] ?? '').replace(/(\d\d)(\d\d)(\d\d)/, '$1:$2:$3') +
            'Z',
        ) + 1000;
  const target = file.replace(
    /\.log$/,
    `-${utcStamp(new Date(Math.max(now.getTime(), after)))}.log`,
  );
  renameSync(file, target);
  return target;
};

/** How many rotated `main-<stamp>.log` files stay: the newest, as the studio log keeps. */
const ROTATED_LOGS_KEPT = 3;

/** The names of the rotated copies of `file` (`<name>-<stamp>.log`), oldest first (the stamp sorts by time). */
const rotatedCopies = (file: string): string[] => {
  const stem = basename(file).replace(/\.log$/, '');
  const rotated = new RegExp(`^${stem}-\\d{8}T\\d{6}Z\\.log$`);
  return readdirSync(dirname(file), { withFileTypes: true })
    .filter((one) => one.isFile() && rotated.test(one.name))
    .map((one) => one.name)
    .sort();
};

/** Removes the rotated copies of `file` but the newest `keep` (the stamp sorts by time); one that cannot go stays for the next open. */
const pruneRotatedLogs = (file: string, keep = ROTATED_LOGS_KEPT): void => {
  const folder = dirname(file);
  const copies = rotatedCopies(file);
  for (const name of copies.slice(0, Math.max(0, copies.length - keep))) {
    try {
      rmSync(join(folder, name));
    } catch {
      // held by another program: the next open prunes it again
    }
  }
};

/**
 * Opens `file` for appending: makes its folder, rotates an old big file, keeps the newest three rotated ones and answers a
 * port whose `append` writes a line. Rotation or folder trouble is not fatal: the appends then fail and the log
 * (`createShellLog`) drops them.
 */
export const openShellLogFile = (
  file: string,
  maxBytes = LOG_ROTATE_BYTES,
  now: Date = new Date(),
): LogFilePort => {
  try {
    mkdirSync(dirname(file), { recursive: true });
    rotateLog(file, maxBytes, now);
    pruneRotatedLogs(file);
  } catch {
    // The appends below fail the same way and are dropped.
  }
  return {
    append: (line) => {
      appendFileSync(file, line);
      // a long run keeps the bound too: the line just written is in the copy that goes, so none is lost
      try {
        if (rotateLog(file, maxBytes) !== undefined) pruneRotatedLogs(file);
      } catch {
        // held by another program: the next line looks again
      }
    },
  };
};
