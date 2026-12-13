import { existsSync } from 'node:fs';
import { mkdir, rm, statfs } from 'node:fs/promises';
import { homedir, hostname, tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  AppError,
  isRecord,
  pathPairFromWindows,
  REPORT_FILE_STEM,
  REPORT_FORMAT,
  REPORT_JOB_DAYS,
  REPORT_JOBS_MAX,
  REPORT_MAX_BYTES,
  REPORT_VERSION,
  TRANSFER_EXTENSION,
} from '@onart/contracts';
import { freeName } from '@onart/core';

import { readInstallRecord } from '../engine/install/record.ts';
import { renameRetrying } from '../files/rename-retrying.ts';
import { createArchive } from '../transfer/archive.ts';
import { reportRoomOf } from './report-memory.ts';
import { findLogs, readLog } from './report-logs.ts';
import { blankSecrets, readSecrets } from './report-secrets.ts';

import type {
  HardwareFacts,
  ReportFile,
  ReportJob,
  ReportConfigState,
  ReportLog,
  ReportMemoryReading,
  ReportPreview,
  ReportRoom,
  ReportVersions,
  ReportWritten,
} from '@onart/contracts';
import type { Clock, TransferTable } from '@onart/core';
import type { FoundLog } from './report-logs.ts';

/** The room the file keeps beside its logs for `report.json` and the zip's own records. */
const REPORT_JSON_ROOM = 2 * 1024 * 1024;
/** The bytes the zip adds to each entry besides its name (local header, directory record, their zip64 fields). */
const ENTRY_OVERHEAD = 30 + 20 + 46 + 28;
/** The bytes of the zip's ending. */
const ARCHIVE_TAIL = 56 + 20 + 22;
/** A job's error message is cut here: it says what went wrong, never a whole dump. */
const JOB_MESSAGE_CHARS = 2000;
const DAY_MS = 86_400_000;

/** The name the uninstaller's stop log has in the user's temporary folder. */
const UNINSTALL_STOP_LOG = 'onart-uninstall-stop.txt';

/**
 * Where the uninstaller leaves its stop log: the user's own temporary folder, read from `LOCALAPPDATA` because a studio runs with a
 * TEMP of its own.
 */
const uninstallStopLog = (): string => {
  const local = process.env.LOCALAPPDATA;
  return local === undefined || local === ''
    ? join(tmpdir(), UNINSTALL_STOP_LOG)
    : join(local, 'Temp', UNINSTALL_STOP_LOG);
};

/** The recent jobs, newest first: what the report lists of them. */
export type ReadReportJobs = (since: string, limit: number) => readonly ReportJob[];

/** What a support report is gathered from: the folders, the facts the caller knows, and the database's jobs. */
export interface ReportSources {
  readonly dataDir: string;
  /** ComfyUI's home in force: its `install.json` names the engine's versions. */
  readonly engineHome: string;
  /** Whether the caller could read `config.json`; the report says it, and goes on with the defaults when it could not. */
  readonly config: ReportConfigState;
  /** Onart's version and build id. */
  readonly app: { readonly version: string; readonly build: string };
  /** The settings export's table: what `config.json` keeps as a secret. */
  readonly table: TransferTable;
  /** The PC's hardware: the studio's read when it runs, else one probe; null when it cannot be read. */
  readonly hardware: () => Promise<HardwareFacts | null>;
  /** llama.cpp's build number, when one is installed. */
  readonly llamaBuild: () => Promise<number | undefined>;
  readonly jobs: ReadReportJobs;
  /**
   * The studio's last memory reading (never a new probe of the card); without it the report says it was written without a studio.
   */
  readonly memory?: (() => ReportMemoryReading) | undefined;
  /** The room each job waiting for room was last judged by, by job id: the studio's live state, which no stored row keeps. */
  readonly rooms?: (() => ReadonlyMap<string, ReportRoom>) | undefined;
  readonly clock: Clock;
  /** The uninstaller's stop log; {@link uninstallStopLog} by default. */
  readonly uninstallLog?: string | undefined;
}

/** The text at `path` inside a record, or null. */
const textAt = (record: unknown, ...path: string[]): string | null => {
  let at: unknown = record;
  for (const key of path) at = isRecord(at) ? at[key] : undefined;
  return typeof at === 'string' && at !== '' ? at : null;
};

/** The versions of what runs: Onart, the engine's record, llama.cpp and the first card's driver. */
const versionsOf = async (
  sources: ReportSources,
  hardware: HardwareFacts | null,
): Promise<ReportVersions> => {
  const record = await readInstallRecord(join(sources.engineHome, 'install.json'));
  const comfyui =
    record === undefined
      ? null
      : { tag: textAt(record, 'comfyui', 'tag'), commit: textAt(record, 'comfyui', 'commit') };
  const card = hardware?.gpus.find((gpu) => !gpu.integrated) ?? hardware?.gpus[0];
  return {
    app: sources.app.version,
    build: sources.app.build,
    comfyui,
    python: textAt(record, 'torch', 'python'),
    torch: textAt(record, 'torch', 'torch'),
    cuda: textAt(record, 'torch', 'cuda'),
    llama: (await sources.llamaBuild()) ?? null,
    driver: card?.driver ?? null,
  };
};

/** The facts of a report and its list, before a byte of it is written. */
interface Gathered {
  readonly logs: readonly FoundLog[];
  readonly secrets: readonly string[];
  readonly file: ReportFile;
}

/** The jobs of the last days with their error messages cut and their secrets blanked: a job's row never carries its prompt. */
const recentJobs = (sources: ReportSources, secrets: readonly string[]): ReportJob[] => {
  const since = new Date(sources.clock.now().getTime() - REPORT_JOB_DAYS * DAY_MS).toISOString();
  const rooms = sources.rooms?.();
  return sources.jobs(since, REPORT_JOBS_MAX).map((job) => {
    const waiting = job.state === 'waiting_gpu' ? rooms?.get(job.id) : undefined;
    const room = waiting ?? job.room;
    return {
      ...job,
      ...(room === undefined ? {} : { room }),
      error:
        job.error === null
          ? null
          : {
              code: job.error.code,
              message: blankSecrets(job.error.message.slice(0, JOB_MESSAGE_CHARS), secrets),
            },
    };
  });
};

/** Reads what the report holds: the secrets first (once), then the logs' list, the versions, the hardware and the jobs. */
const gather = async (sources: ReportSources): Promise<Gathered> => {
  const secrets = await readSecrets(sources.dataDir, sources.table);
  const logs = await findLogs(
    sources.dataDir,
    sources.uninstallLog ?? uninstallStopLog(),
    REPORT_MAX_BYTES - REPORT_JSON_ROOM,
  );
  const hardware = await sources.hardware();
  const reading: ReportMemoryReading = sources.memory?.() ?? {
    memory: null,
    reason: 'no-studio',
  };
  return {
    logs,
    secrets,
    file: {
      format: REPORT_FORMAT,
      version: REPORT_VERSION,
      createdAt: sources.clock.now().toISOString(),
      config: sources.config,
      pc: hostname(),
      versions: await versionsOf(sources, hardware),
      hardware,
      days: REPORT_JOB_DAYS,
      jobs: recentJobs(sources, secrets),
      logs: logs.map((log) => log.row),
      memory: reading.memory,
      ...(reading.memory === null ? { memoryReason: reading.reason } : {}),
    },
  };
};

const jsonBytes = (file: ReportFile): Buffer => Buffer.from(`${JSON.stringify(file, null, 2)}\n`);

/** The list the ask shows, from what was gathered; `bytes` is the file's weight with the logs as kept. */
const previewOf = (gathered: Gathered, bytes: number): ReportPreview => ({
  logs: gathered.file.logs,
  versions: gathered.file.versions,
  hardware: gathered.file.hardware,
  jobs: {
    count: gathered.file.jobs.length,
    failed: gathered.file.jobs.filter((job) => job.state === 'failed').length,
    days: REPORT_JOB_DAYS,
  },
  bytes,
});

/** The weight of the file: `report.json`, every log entry as kept, and the zip's records. */
const weightOf = (gathered: Gathered): number => {
  const names = gathered.logs.flatMap((log) => log.row.files.map((name) => `logs/${name}`));
  const kept = gathered.logs.reduce((sum, log) => sum + log.row.kept, 0);
  const records = ['report.json', ...names].reduce(
    (sum, name) => sum + ENTRY_OVERHEAD + 2 * Buffer.byteLength(name),
    ARCHIVE_TAIL,
  );
  return Math.min(REPORT_MAX_BYTES, jsonBytes(gathered.file).length + kept + records);
};

/** What the file would hold, listed before it is written. Reads files only. */
export const previewReport = async (sources: ReportSources): Promise<ReportPreview> => {
  const gathered = await gather(sources);
  return previewOf(gathered, weightOf(gathered));
};

/** A new report's path in `folder`: `Onart-report-<YYYY-MM-DD-HHMM>.zip`, numbered when that name or its part is taken. */
const reportFile = (folder: string, now: Date): string => {
  const stamp = now.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const name = freeName(`${REPORT_FILE_STEM}-${stamp}`, '-', (one) => {
    const file = join(folder, `${one}${TRANSFER_EXTENSION}`);
    return existsSync(file) || existsSync(`${file}.part`);
  });
  return join(folder, `${name}${TRANSFER_EXTENSION}`);
};

/** Refuses a drive that cannot hold the file; a drive that does not answer is tried. */
const checkRoom = async (folder: string, bytes: number): Promise<void> => {
  const facts = await statfs(existsSync(folder) ? folder : parse(folder).root).catch(
    () => undefined, // the drive did not say: the write itself finds out
  );
  if (facts !== undefined && facts.bavail * facts.bsize < bytes) {
    throw new AppError('CONFLICT', `There is no room for the report on the drive of ${folder}`, {
      details: { reason: 'low-disk' },
    });
  }
};

/** A failure of the write as the studio tells it: no room, a log that could not be read, or the file that could not be written. */
const failureOf = (error: unknown, stage: 'read' | 'write'): AppError => {
  if (error instanceof AppError) return error;
  const code = isRecord(error) ? error.code : undefined;
  const reason = code === 'ENOSPC' ? 'low-disk' : stage;
  const message = error instanceof Error ? error.message : String(error);
  return new AppError(
    reason === 'low-disk' ? 'CONFLICT' : 'INTERNAL',
    `The report was not written: ${message}`,
    { details: { reason }, cause: error },
  );
};

/** The folder a report goes to: the one named, else the PC's Downloads. */
export const reportFolderOf = (into: string | undefined): string =>
  into ?? join(homedir(), 'Downloads');

/** How a write moves on: bytes done of the total. */
export type ReportProgress = (done: number, total: number) => void;

/**
 * Writes the support report into `into` (made when missing; the PC's Downloads when absent): each log as kept, then `report.json`, through the transfer's zip
 * writer into a `.part` beside its name, renamed at its end. A failure removes the `.part` and throws an `AppError` whose
 * `details.reason` is `low-disk`, `read` or `write`. Reads the data folder only; never waits on the studio.
 */
export const writeReport = async (
  sources: ReportSources,
  into: string | undefined,
  progress: ReportProgress = () => undefined,
): Promise<ReportWritten> => {
  const folder = reportFolderOf(into);
  const gathered = await gather(sources);
  const total = weightOf(gathered);
  await mkdir(folder, { recursive: true });
  await checkRoom(folder, total);
  const file = reportFile(folder, sources.clock.now());
  const part = `${file}.part`;
  const archive = await createArchive(part);
  let done = 0;
  let stage: 'read' | 'write' = 'write';
  const logs: ReportLog[] = [];
  try {
    for (const log of gathered.logs) {
      stage = 'read';
      const read = await readLog(log, gathered.secrets);
      stage = 'write';
      logs.push({ ...log.row, withheld: read.withheld });
      for (const entry of read.entries) {
        await archive.addBytes(entry.name, entry.data);
        done += entry.data.length;
        progress(done, total);
      }
    }
    // the list's withheld counts are known now; report.json goes last so it says them
    const written = { ...gathered, file: { ...gathered.file, logs } };
    await archive.addBytes('report.json', jsonBytes(written.file));
    const bytes = await archive.close();
    await renameRetrying(part, file);
    progress(bytes, bytes);
    return { ...previewOf(written, bytes), file: pathPairFromWindows(file) };
  } catch (error) {
    await archive.abort().catch(() => undefined); // the handle may be closed already; the part goes either way
    await rm(part, { force: true });
    throw failureOf(error, stage);
  }
};

/** A job row as the report reads it. */
interface JobRow {
  readonly id: string;
  readonly state: string;
  readonly model: string;
  readonly mode: string;
  readonly created_at: string;
  readonly started_at: string | null;
  readonly finished_at: string | null;
  readonly error: string | null;
}

/** A stored error as `{ code, message }`, or null for none or one that cannot be read. */
const errorOf = (text: string | null): ReportJob['error'] => {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
    return isRecord(parsed) ? { code: textOf(parsed.code), message: textOf(parsed.message) } : null;
  } catch {
    return { code: '', message: '' }; // an error that cannot be read still says the job had one
  }
};

/** The room a stored error carries (`details.room` of a refusal for room), or undefined for an error that holds none. */
const roomOfError = (text: string | null): ReportRoom | undefined => {
  if (text === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) && isRecord(parsed.details)
      ? reportRoomOf(parsed.details.room)
      : undefined;
  } catch {
    return undefined; // an error that cannot be read has no room to list; errorOf already says the job had one
  }
};

/**
 * The jobs made since `since` (ISO), newest first, up to `limit`: state, model, mode, times and error. The query names no column that
 * holds a prompt or a request.
 */
export const readReportJobs =
  (db: DatabaseSync): ReadReportJobs =>
  (since, limit) =>
    (
      db
        .prepare(
          'SELECT id, state, model, mode, created_at, started_at, finished_at, error FROM jobs WHERE created_at >= ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(since, limit) as unknown as JobRow[]
    ).map((row) => {
      const room = roomOfError(row.error);
      return {
        id: row.id,
        state: row.state,
        model: row.model,
        mode: row.mode,
        createdAt: row.created_at,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        error: errorOf(row.error),
        ...(room === undefined ? {} : { room }),
      };
    });

/**
 * The studio's database opened read-only, for a report gathered while the studio is closed (or by another process beside it): it
 * never writes, migrates or waits on a write. Undefined when there is no database. The caller closes it.
 */
export const openReportDatabase = (file: string): DatabaseSync | undefined =>
  existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : undefined;
