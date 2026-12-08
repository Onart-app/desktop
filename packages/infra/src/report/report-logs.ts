import { open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { mayCarryPrompt, REPORT_LOG_BYTES, WITHHELD_LINE } from '@onart/contracts';

import { blankSecrets } from './report-secrets.ts';

import type { ReportLog, ReportLogPart } from '@onart/contracts';

/** One log family: where its files lie, which names are its own (the log and its rotated copies), and the part that writes it. */
interface LogFamily {
  readonly family: string;
  readonly part: ReportLogPart;
  /** The folder, relative to the data folder; absent for the uninstaller's stop log, which lies where the uninstaller wrote it. */
  readonly folder?: readonly string[];
  readonly names: RegExp;
  /** Lines that may carry a prompt's text are withheld (the assistant's log). */
  readonly withholds?: true;
}

/**
 * Every log of the app, in the order the report keeps them when the whole file's bound is near: the studio's own log first. Each
 * family is the log and the copies its rotation left (`studio-<stamp>.log`, `engine.1.log`, `web.old.log`, `main-<stamp>.log`).
 */
const FAMILIES: readonly LogFamily[] = [
  { family: 'studio', part: 'studio', folder: ['logs'], names: /^studio(?:-[\w.]+)?\.log$/ },
  {
    family: 'console',
    part: 'launcher',
    folder: ['logs'],
    names: /^server-console(?:\.\d+)?\.log$/,
  },
  { family: 'engine', part: 'engine', folder: ['logs'], names: /^engine(?:\.\d+)?\.log$/ },
  {
    family: 'llm',
    part: 'assistant',
    folder: ['logs'],
    names: /^llm(?:\.\d+)?\.log$/,
    withholds: true,
  },
  { family: 'shell', part: 'shell', folder: ['shell', 'logs'], names: /^main(?:-[\w.]+)?\.log$/ },
  { family: 'mcp', part: 'studio', folder: ['logs'], names: /^mcp(?:\.\d+)?\.log$/ },
  { family: 'web', part: 'studio', folder: ['logs'], names: /^web(?:\.old)?\.log$/ },
  { family: 'uninstall', part: 'installer', names: /^onart-uninstall-stop\.txt$/ },
];

/** One file of a family on disk. */
interface LogFile {
  readonly path: string;
  readonly bytes: number;
  readonly mtimeMs: number;
}

/** A family as found: its files oldest first, what each keeps, and the list's row. */
export interface FoundLog {
  readonly row: ReportLog;
  /** Each file with the newest bytes the report keeps of it (0: left out), in the row's order. */
  readonly files: readonly (LogFile & { readonly kept: number })[];
  readonly withholds: boolean;
}

/** The files of `family` in `folder`, oldest first. */
const filesOf = async (folder: string, ours: (name: string) => boolean): Promise<LogFile[]> => {
  // a folder that is not there holds no log of this family
  const entries = await readdir(folder).catch((): string[] => []);
  const files = await Promise.all(
    entries.filter(ours).map(async (name) => {
      const path = join(folder, name);
      const facts = await stat(path).catch(() => undefined);
      return facts?.isFile() === true ? [{ path, bytes: facts.size, mtimeMs: facts.mtimeMs }] : [];
    }),
  );
  return files.flat().sort((a, b) => a.mtimeMs - b.mtimeMs);
};

/** The newest `room` bytes of the files (oldest first), as each file's share. */
const sharesOf = (files: readonly LogFile[], room: number): number[] => {
  let left = room;
  return files
    .toReversed()
    .map((file) => {
      const kept = Math.min(file.bytes, left);
      left -= kept;
      return kept;
    })
    .toReversed();
};

/**
 * Every log family the data folder (and the uninstaller) holds, each with the newest {@link REPORT_LOG_BYTES} it keeps and, once
 * `budget` bytes are given out, nothing more: a family the PC lacks is left out of the list.
 */
export const findLogs = async (
  dataDir: string,
  uninstallLog: string,
  budget: number,
): Promise<FoundLog[]> => {
  let left = budget;
  const found: FoundLog[] = [];
  for (const one of FAMILIES) {
    const files =
      one.folder === undefined
        ? await filesOf(dirname(uninstallLog), (name) => name === basename(uninstallLog))
        : await filesOf(join(dataDir, ...one.folder), (name) => one.names.test(name));
    if (files.length === 0) continue;
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const shares = sharesOf(files, Math.min(REPORT_LOG_BYTES, left));
    const kept = shares.reduce((sum, share) => sum + share, 0);
    left -= kept;
    const withShares = files.map((file, index) => ({ ...file, kept: shares[index] ?? 0 }));
    found.push({
      row: {
        family: one.family,
        part: one.part,
        files: withShares.filter((file) => file.kept > 0).map((file) => basename(file.path)),
        bytes,
        kept,
        cut: kept < bytes,
      },
      files: withShares,
      withholds: one.withholds === true,
    });
  }
  return found;
};

/** The last `kept` bytes of a file; when that starts mid-line, the cut line goes too (half a line could hold half a secret). */
const tailOf = async (file: LogFile & { readonly kept: number }): Promise<string> => {
  const handle = await open(file.path, 'r');
  try {
    const buffer = Buffer.alloc(file.kept);
    const start = file.bytes - file.kept;
    const { bytesRead } = await handle.read(buffer, 0, file.kept, start);
    const text = buffer.toString('utf8', 0, bytesRead);
    return start === 0 ? text : text.slice(text.indexOf('\n') + 1);
  } finally {
    await handle.close();
  }
};

/** A log's text as it leaves the PC: prompt-bearing lines withheld when the family withholds, and every secret blanked. */
const cleanText = (
  text: string,
  withholds: boolean,
  secrets: readonly string[],
): { text: string; withheld: number } => {
  let withheld = 0;
  const lines = withholds
    ? text.split('\n').map((line) => {
        if (!mayCarryPrompt(line)) return line;
        withheld += 1;
        return WITHHELD_LINE;
      })
    : [text];
  return { text: blankSecrets(lines.join('\n'), secrets), withheld };
};

/** One entry of a report's `logs/` folder: its name and its cleaned bytes. */
export interface LogEntry {
  readonly name: string;
  readonly data: Buffer;
}

/**
 * The entries a found family writes, each the newest bytes kept of one file with its prompt lines withheld and its secrets blanked,
 * and the count of lines withheld. @throws when a file cannot be read
 */
export const readLog = async (
  log: FoundLog,
  secrets: readonly string[],
): Promise<{ entries: LogEntry[]; withheld: number }> => {
  let withheld = 0;
  const entries: LogEntry[] = [];
  for (const file of log.files.filter((one) => one.kept > 0)) {
    const cleaned = cleanText(await tailOf(file), log.withholds, secrets);
    withheld += cleaned.withheld;
    entries.push({ name: `logs/${basename(file.path)}`, data: Buffer.from(cleaned.text, 'utf8') });
  }
  return { entries, withheld };
};
