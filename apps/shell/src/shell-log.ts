/**
 * The shell's own log: start-up problems, the agent API's refusals and errors, the quit.
 * JSON lines like the studio's `studio.log` (`{"time","level","msg",...fields}`), written to
 * `<data>/shell/logs/main.log`, which the agent API's `logs --source shell` reads. The line format and
 * the rules of what may be written live here, pure; the file is behind {@link LogFilePort}
 * (`shell-log-file.ts`). A log must never cost the shell anything: a failing write is dropped.
 * Never log a token, a header or a request body: fields are short, plain facts.
 */
import { join } from 'node:path';

import { shellPaths } from './paths.ts';

/** The level of one line. */
export type LogLevel = 'info' | 'warn' | 'error';

/** The facts that go with a line: short plain values. */
export type LogFields = Readonly<Record<string, string | number | boolean | undefined>>;

/** Writes one line at a level; the shell's log port. */
export interface ShellLog {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

/** A log that writes nowhere: a window opened before the data folder is known (so before there is a log file) has no other. */
export const SILENT_LOG: ShellLog = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Appends one finished line (with its newline) to the log file. */
export interface LogFilePort {
  append(line: string): void;
}

/** A string field is cut at this many characters: a stack or a page title must not fill the file. */
const FIELD_MAX_CHARS = 500;

/** Where the log lives: `<data>/shell/logs/main.log` (the folder Electron's `logs` path points at). */
export const shellLogFile = (dataDir: string): string => join(shellPaths(dataDir).logs, 'main.log');

/** The text of a thrown value for a field. */
export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const cut = (value: LogFields[string]): LogFields[string] =>
  typeof value === 'string' && value.length > FIELD_MAX_CHARS
    ? `${value.slice(0, FIELD_MAX_CHARS)}…`
    : value;

/** One log line: ISO time, level, message, then the fields (a field cannot overwrite the first three). */
export const logLine = (
  level: LogLevel,
  msg: string,
  fields: LogFields | undefined,
  now: number,
): string => {
  const cleaned: Record<string, LogFields[string]> = {};
  for (const [key, value] of Object.entries(fields ?? {})) cleaned[key] = cut(value);
  return `${JSON.stringify({ ...cleaned, time: new Date(now).toISOString(), level, msg })}\n`;
};

/** A log over `file`; `now` is the clock in epoch milliseconds (tests move it). */
export const createShellLog = (file: LogFilePort, now: () => number = Date.now): ShellLog => {
  const write = (level: LogLevel, msg: string, fields?: LogFields): void => {
    try {
      file.append(logLine(level, msg, fields, now()));
    } catch {
      // A log that cannot be written is not worth a crash of the shell.
    }
  };
  return {
    info: (msg, fields) => {
      write('info', msg, fields);
    },
    warn: (msg, fields) => {
      write('warn', msg, fields);
    },
    error: (msg, fields) => {
      write('error', msg, fields);
    },
  };
};
