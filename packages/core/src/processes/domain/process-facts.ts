import { normalizePath } from '@onart/contracts';

/**
 * What Windows says about a live process (CIM `Win32_Process`). The start time tells a
 * process apart from a later one that reuses its PID; the exe path and the command line tell
 * our engine apart from a foreign program.
 */
export interface ProcessFacts {
  readonly pid: number;
  readonly parentPid: number;
  /** Null when Windows hides it (a protected or system process). */
  readonly exePath: string | null;
  /** Null when Windows hides it. */
  readonly commandLine: string | null;
  /** UTC ISO-8601 with milliseconds. */
  readonly startedAt: string;
}

/**
 * A run of backslashes at `index`: before a quote `2n` give `n` and leave the quote to
 * delimit, `2n + 1` give `n` and a literal quote (`CommandLineToArgvW`).
 */
const backslashRun = (line: string, index: number): { text: string; next: number } => {
  let end = index;
  while (line.charAt(end) === '\\') {
    end += 1;
  }
  const count = end - index;
  if (line.charAt(end) !== '"') {
    return { text: '\\'.repeat(count), next: end };
  }
  const half = '\\'.repeat(Math.floor(count / 2));
  return count % 2 === 1 ? { text: `${half}"`, next: end + 1 } : { text: half, next: end };
};

/**
 * Splits a Windows command line by the `CommandLineToArgvW` rules our own spawns rely on
 * (Node quotes arguments that way): whitespace separates, double quotes group, backslashes
 * escape only a quote.
 */
export const commandLineArgs = (commandLine: string): string[] => {
  const args: string[] = [];
  let current = '';
  let quoted = false;
  let started = false;
  let index = 0;
  while (index < commandLine.length) {
    const char = commandLine.charAt(index);
    index += 1;
    if (char === '\\') {
      const run = backslashRun(commandLine, index - 1);
      current += run.text;
      index = run.next;
      started = true;
    } else if (char === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && (char === ' ' || char === '\t')) {
      if (started) {
        args.push(current);
      }
      current = '';
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) {
    args.push(current);
  }
  return args;
};

/** True when `path` lies inside `folder` (Windows rules: case-insensitive, either slash). */
export const isInsideFolder = (path: string, folder: string): boolean =>
  normalizePath(path).startsWith(`${normalizePath(folder)}\\`);
