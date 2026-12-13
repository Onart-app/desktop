import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { mayCarryPrompt, resolvePathArg, WITHHELD_LINE } from '@onart/contracts';
import { dataFolderProblemText, resolveDataFolder } from '@onart/contracts/light';

import { invalidInput } from './failure.ts';
import { succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome } from './studio-call.ts';

/** The logs `onart logs` reads, by name: a fixed file of the data folder each, so it works with the studio closed. */
const LOG_FILES: Readonly<Record<string, readonly string[]>> = {
  back: ['logs', 'studio.log'],
  console: ['logs', 'server-console.log'],
  engine: ['logs', 'engine.log'],
  llm: ['logs', 'llm.log'],
  mcp: ['logs', 'mcp.log'],
  shell: ['shell', 'logs', 'main.log'],
  front: ['logs', 'web.log'],
};

/** The names of the sources, in the order `onart logs` lists them. */
export const LOG_SOURCES: readonly string[] = Object.keys(LOG_FILES);

/** How much of the end of a file is read: the search never reaches further back than this. */
const READ_TAIL_BYTES = 1024 * 1024;
/** The lines an answer holds unless `--tail` says otherwise. */
const DEFAULT_TAIL = 30;
/** A line is cut here (with an ellipsis) unless `--full`. */
const LINE_CHARS = 300;
/** An answer holds at most this much text unless `--full`; the oldest lines go first. */
const ANSWER_BYTES = 8 * 1024;
/** The same two bounds under `--full`: the log is never handed over whole. */
const FULL_LINE_CHARS = 4000;
const FULL_ANSWER_BYTES = 64 * 1024;

const ESC = String.fromCharCode(27);
/** A terminal colour or cursor code. */
const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');

/** pino's numeric levels by name; a level written as a word stays as it is. */
const LEVEL_NAMES: Readonly<Record<number, string>> = {
  10: 'trace',
  20: 'debug',
  30: 'info',
  40: 'warn',
  50: 'error',
  60: 'fatal',
};
const ERROR_LEVELS: ReadonlySet<string> = new Set(['warn', 'error', 'fatal']);
/** What marks an error in a line that is not pino's (the engine's, the helper's). */
const ERROR_WORDS = /\b(error|fatal|exception|traceback|failed|out of memory)\b/i;

const DURATION = /^(\d+)\s*(s|m|h|d)$/i;
const DURATION_MS: Readonly<Record<string, number>> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** What `onart logs <source>` was asked for. */
export interface LogsQuery {
  readonly source: string;
  readonly errors?: boolean | undefined;
  readonly tail?: number | undefined;
  /** `10m`, `2h`, `30s`, `1d`: only lines from that long ago. */
  readonly since?: string | undefined;
  /** A pattern (case-blind; a text that is no pattern matches as itself). */
  readonly grep?: string | undefined;
  readonly full?: boolean | undefined;
  readonly dataDir?: string | undefined;
}

/** One line of a log as `onart logs` shows it. */
interface Entry {
  readonly text: string;
  /** Its time in ms, when the line carries one (pino's). */
  readonly at: number | undefined;
  readonly error: boolean;
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A pino error object (or a plain string) as one short phrase. */
const errPhrase = (err: unknown): string => {
  if (typeof err === 'string') return err;
  if (typeof err !== 'object' || err === null) return '';
  const { type, message } = err as { type?: unknown; message?: unknown };
  return [asText(type), asText(message)].filter((part) => part !== '').join(': ');
};

/** A pino line as `time level module msg | err`; undefined when the text is not a pino object. */
const pinoEntry = (line: string): Entry | undefined => {
  if (!line.startsWith('{')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined; // a cut or half-written line: shown as text
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const level =
    typeof record.level === 'number' ? (LEVEL_NAMES[record.level] ?? 'info') : asText(record.level);
  const time =
    typeof record.time === 'number' ? new Date(record.time).toISOString() : asText(record.time);
  const at = time === '' ? undefined : Date.parse(time);
  const err = errPhrase(record.err);
  const head = [time.replace(/\.\d+Z$/, 'Z'), level, asText(record.module), asText(record.msg)];
  return {
    text: head.filter((part) => part !== '').join(' ') + (err === '' ? '' : ` | ${err}`),
    at: at !== undefined && Number.isFinite(at) ? at : undefined,
    error: ERROR_LEVELS.has(level),
  };
};

/** A line of any log: pino's made compact, any other stripped of colour codes; the helper's prompt-bearing lines withheld. */
const entryOf = (raw: string, source: string): Entry => {
  const line = raw.replace(ANSI, '').trim();
  const entry = pinoEntry(line) ?? { text: line, at: undefined, error: ERROR_WORDS.test(line) };
  return source === 'llm' && mayCarryPrompt(line) ? { ...entry, text: WITHHELD_LINE } : entry;
};

/** The line ComfyUI prints above and below an error it wraps in a banner. */
const BANNER = /\*{5,}\s*ERROR\s*\*{5,}/;
/** The banner about the frontend package's version: harmless, it never marks an error. */
const FRONTEND_BANNER = /frontend is shipped in a pip package/i;

/**
 * The banner blocks of a log as errors: the lines between two `*** ERROR ***` lines are the error's own text, so they are marked like
 * the lines that wrap them; the frontend-version banner is none. An opening line with no closing one marks nothing more.
 */
const withBanners = (entries: readonly Entry[]): Entry[] => {
  const marked = [...entries];
  let from = 0;
  while (from < marked.length) {
    if (!BANNER.test(marked[from]?.text ?? '')) {
      from += 1;
      continue;
    }
    const to = marked.findIndex((entry, index) => index > from && BANNER.test(entry.text));
    if (to === -1) {
      break;
    }
    const harmless = marked.slice(from, to + 1).some((entry) => FRONTEND_BANNER.test(entry.text));
    const block = marked.slice(from, to + 1).map((entry) => ({ ...entry, error: !harmless }));
    marked.splice(from, block.length, ...block);
    from = to + 1;
  }
  return marked;
};

/** The last bytes of `file` as lines (the first one dropped when it begins mid-line); none for a file that is not there. */
const tailLines = async (
  file: string,
): Promise<{ lines: string[]; mtimeMs: number; missing: boolean }> => {
  try {
    const handle = await open(file, 'r');
    try {
      const { size, mtimeMs } = await handle.stat();
      const start = Math.max(0, size - READ_TAIL_BYTES);
      const buffer = Buffer.alloc(size - start);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8', 0, bytesRead).split(/\r?\n/);
      return {
        lines: (start > 0 ? lines.slice(1) : lines).filter((line) => line.trim() !== ''),
        mtimeMs,
        missing: false,
      };
    } finally {
      await handle.close();
    }
  } catch {
    return { lines: [], mtimeMs: 0, missing: true }; // no such file, or not readable: the answer says so, never an empty list
  }
};

/** The pattern of `--grep`: a regular expression when it is one, else the text itself. */
const patternOf = (text: string): RegExp => {
  try {
    return new RegExp(text, 'i');
  } catch {
    return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
};

/**
 * Keeps the entries from `since` on. A line without a time takes the verdict of the line before it (a stack trace stays with its
 * message); before any timed line the file's own last write decides.
 */
const sinceFilter = (entries: readonly Entry[], cutoff: number, mtimeMs: number): Entry[] => {
  let inRange = mtimeMs >= cutoff;
  return entries.filter((entry) => {
    if (entry.at !== undefined) inRange = entry.at >= cutoff;
    return inRange;
  });
};

const cut = (text: string, chars: number): string =>
  text.length > chars ? `${text.slice(0, chars)}…` : text;

/** The newest lines that fit `bytes`; how many older ones went. */
const fitting = (lines: readonly string[], bytes: number): { kept: string[]; omitted: number } => {
  let size = 0;
  let from = lines.length;
  while (from > 0 && size + Buffer.byteLength(lines[from - 1] ?? '') + 1 <= bytes) {
    from -= 1;
    size += Buffer.byteLength(lines[from] ?? '') + 1;
  }
  return { kept: lines.slice(from), omitted: from };
};

/** The instant `--since` reaches back to: undefined for none, null for a span that is not one. */
const cutoffOf = (since: string | undefined, now: number): number | null | undefined => {
  if (since === undefined) return undefined;
  const span = DURATION.exec(since.trim());
  return span === null
    ? null
    : now - Number(span[1]) * (DURATION_MS[(span[2] ?? 's').toLowerCase()] ?? 1000);
};

/** The entries that pass `--since` (as `cutoff`), `--errors` and `--grep`. */
const chosen = (
  entries: readonly Entry[],
  query: LogsQuery,
  cutoff: number | undefined,
  mtimeMs: number,
): Entry[] => {
  const recent = cutoff === undefined ? [...entries] : sinceFilter(entries, cutoff, mtimeMs);
  const errors = query.errors === true ? recent.filter((entry) => entry.error) : recent;
  const pattern = query.grep === undefined ? undefined : patternOf(query.grep);
  return pattern === undefined ? errors : errors.filter((entry) => pattern.test(entry.text));
};

/**
 * The data folder to read: `--data-dir` in any path form, else the CLI's own: the repo's, or an installed CLI's, found by the
 * order the app starts by (it only looks, and makes nothing). The CLI's own is surely the studio's only when `ONART_URL` does
 * not name another studio, whose folder is unknown here: then undefined.
 * @throws {Error} with the reason when the install's pointer cannot start a studio (a folder that is not there, a broken file).
 */
export const dataDirOf = (io: CliEnvironment, typed: string | undefined): string | undefined => {
  if (typed !== undefined) {
    return resolvePathArg(typed, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }).win;
  }
  const named = io.env.ONART_URL;
  if (named !== undefined && named.trim() !== '') return undefined;
  if (io.dataDir !== undefined || io.install === undefined) return io.dataDir;
  const found = resolveDataFolder({
    explicit: undefined,
    install: io.install.folder,
    look: io.install.look,
  });
  if (found.kind === 'ready') return found.dataDir;
  throw new Error(found.kind === 'problem' ? dataFolderProblemText(found.problem) : found.message);
};

/** The data folder to read, or the refusal: «not known» when `ONART_URL` names a studio, else the reason it cannot be found. */
const knownDataDir = (io: CliEnvironment, typed: string | undefined): string | CliFailure => {
  try {
    return dataDirOf(io, typed) ?? noDataDir();
  } catch (error) {
    return invalidInput(error instanceof Error ? error.message : String(error));
  }
};

/** The refusal when no data folder is surely known: reading the wrong one would answer «no lines» as if nothing was wrong. */
const noDataDir = (): CliFailure => {
  const refused = invalidInput(
    'The data folder of the studio is not known (ONART_URL names a studio): pass --data-dir <folder>',
  );
  return {
    ...refused,
    error: { ...refused.error, next: 'onart logs <source> --data-dir <folder>' },
  };
};

/**
 * `onart logs` (no source): the sources, each `{ name, bytes, lastAt }` (no `lastAt` for a log that was never written). It reads
 * the files of the data folder and asks the studio nothing, so it works with the studio closed.
 */
export async function logSourcesCommand(
  io: CliEnvironment,
  typedDataDir?: string,
): Promise<CliOutcome> {
  const dir = knownDataDir(io, typedDataDir);
  if (typeof dir !== 'string') return dir;
  const sources = await Promise.all(
    LOG_SOURCES.map(async (name) => {
      try {
        const { size, mtime } = await stat(join(dir, ...(LOG_FILES[name] ?? [])));
        return { name, bytes: size, lastAt: mtime.toISOString() };
      } catch {
        return { name, bytes: 0 }; // never written
      }
    }),
  );
  return succeed({ sources }, `${String(sources.length)} sources`);
}

/**
 * `onart logs <source> [--errors] [--tail n] [--since 10m] [--grep x] [--full]`: the last lines of one log as `{ source, lines }`, read from the data folder (the studio may be closed). A studio (pino) line reads `time level module msg | err`, any
 * other line has its colour codes taken off; a line is cut at 300 characters and the answer at 8 KB, the oldest lines going first
 * (`omitted` counts them). A source with no file answers a `note` saying so; the helper's (`llm`) lines that may carry a prompt's text
 * (an exception or parse error that echoes a request) are replaced by a marker and counted in `withheld`. `--full` widens both bounds, never lifts them, and adds the log's `file` path. Only the last megabyte of a file is searched.
 * @param now The clock for `--since`.
 */
export async function logsCommand(
  io: CliEnvironment,
  query: LogsQuery,
  now: number = Date.now(),
): Promise<CliOutcome> {
  const relative = Object.hasOwn(LOG_FILES, query.source) ? LOG_FILES[query.source] : undefined;
  if (relative === undefined) {
    return invalidInput(`"${query.source}" is not a log: ${LOG_SOURCES.join(', ')}`, {
      source: query.source,
    });
  }
  const cutoff = cutoffOf(query.since, now);
  if (cutoff === null) {
    return invalidInput('--since takes a number and s, m, h or d: 30s, 10m, 2h, 1d', {
      since: query.since,
    });
  }
  const dir = knownDataDir(io, query.dataDir);
  if (typeof dir !== 'string') return dir;
  const file = join(dir, ...relative);
  const read = await tailLines(file);
  const entries = chosen(
    withBanners(read.lines.map((line) => entryOf(line, query.source))),
    query,
    cutoff,
    read.mtimeMs,
  );
  const wanted = entries.slice(-(query.tail ?? DEFAULT_TAIL)).map((entry) => entry.text);
  const withheld = wanted.filter((text) => text === WITHHELD_LINE).length;
  const full = query.full === true;
  const { kept, omitted } = fitting(
    wanted.map((text) => cut(text, full ? FULL_LINE_CHARS : LINE_CHARS)),
    full ? FULL_ANSWER_BYTES : ANSWER_BYTES,
  );
  return succeed(
    {
      source: query.source,
      ...(full && { file }),
      lines: kept,
      ...(omitted > 0 && { omitted }),
      ...(withheld > 0 && { withheld }),
      ...(read.missing && { note: `no file yet at ${file}: nothing has written this log` }),
    },
    `${String(kept.length)} line(s) of ${query.source}`,
  );
}
