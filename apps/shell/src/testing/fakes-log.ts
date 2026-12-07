/**
 * A fake of the shell's log port: it keeps every line a test caused. Only test files import it.
 */
import type { LogFields, LogLevel, ShellLog } from '../shell-log.ts';

/** One line the shell wrote. */
export interface LoggedLine {
  readonly level: LogLevel;
  readonly msg: string;
  readonly fields: LogFields | undefined;
}

/** A {@link ShellLog} that records its lines. */
export interface FakeLog extends ShellLog {
  readonly lines: LoggedLine[];
  /** The messages in order, for a compact assertion. */
  messages(): string[];
}

/** A fresh {@link FakeLog}. */
export const fakeLog = (): FakeLog => {
  const lines: LoggedLine[] = [];
  const add =
    (level: LogLevel) =>
    (msg: string, fields?: LogFields): void => {
      lines.push({ level, msg, fields });
    };
  return {
    lines,
    messages: () => lines.map((line) => line.msg),
    info: add('info'),
    warn: add('warn'),
    error: add('error'),
  };
};
