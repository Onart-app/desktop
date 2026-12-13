import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { AppError, isRecord, pathPairFromWindows } from '@onart/contracts';
import {
  previewReport,
  readReportJobs,
  reportFolderOf,
  reportMemoryOf,
  reportRoomOf,
  systemClock,
  writeReport,
} from '@onart/infra';

import { engineHomeOf } from './engine-home.ts';
import { callerIn } from './http/remote-guard.ts';
import { statusHolder } from './status-holder.ts';
import { TRANSFER_TABLE } from './transfer-table.ts';

import type { RuntimeLayout } from './runtime-layout.ts';
import type { EnvironmentProcedures } from './environment.ts';
import type { SettingsStore } from './settings.ts';
import type {
  HardwareFacts,
  ModelMemory,
  ReportCause,
  ReportExportInput,
  ReportMemoryReading,
  ReportPreview,
  ReportRoom,
  ReportStatus,
} from '@onart/contracts';
import type { EventBus } from '@onart/core';
import type { ReportSources } from '@onart/infra';
import type { DatabaseSync } from 'node:sqlite';
import type { Logger } from 'pino';

/** How long a report written for another device is served as a download before its file is removed. */
export const REPORT_DOWNLOAD_TTL_MS = 15 * 60_000;

/** The folder of the reports that wait for their download, under the data folder's own `run`: emptied when the studio starts. */
const DOWNLOADS_FOLDER = ['run', 'report'];

/** The use cases of the `report` group, and the download `GET /report/<id>` serves. */
export interface ReportRoutes {
  reportPreview: () => Promise<ReportPreview>;
  /** `report.export`; `context` is the call's oRPC context: a call from another device gets its file as a download. */
  reportExport: (input: ReportExportInput, context: unknown) => ReportStatus;
  reportStatus: () => ReportStatus;
  /** The file a download id names while its life lasts (any number of times: a read changes nothing), or undefined once it ended. */
  reportDownload: (id: string) => { readonly file: string; readonly name: string } | undefined;
}

/** What the report is built over, out of the wiring's own parts: the studio's own connection, settings, hardware read and engines' state. */
export interface ReportDeps {
  readonly database: { readonly db: DatabaseSync };
  readonly config: { readonly dataDir: string };
  readonly layout: RuntimeLayout;
  readonly settings: Pick<SettingsStore, 'config'>;
  readonly router: {
    /** The studio's read of the hardware (`system.hardware`'s). */
    readonly readHardware: () => Promise<{ readonly facts: HardwareFacts | null }>;
    readonly environment: Pick<EnvironmentProcedures, 'status'>;
  };
  readonly bus: EventBus;
  readonly log: Logger;
}

/** Why a report failed, from the gatherer's `details.reason`. */
const causeOf = (error: unknown): ReportCause => {
  const reason =
    error instanceof AppError && isRecord(error.details) ? error.details.reason : undefined;
  return reason === 'low-disk' ? 'room' : reason === 'read' ? 'read' : 'write';
};

/** What the studio last said of its memory and of the room each waiting job was judged by, as the bus carried it. */
interface Held {
  readonly memory: () => ReportMemoryReading;
  readonly rooms: () => ReadonlyMap<string, ReportRoom>;
}

/**
 * Keeps the last `memory.changed` reading and, for each job that waits for room, the room its gate judged last (the verdict rides
 * `job.updated`; no stored row keeps it). Reading what was kept loads, unloads and waits on nothing, and takes no new probe of the card.
 * A job's entry ends with its next update that no longer waits for room. The listener lives as long as the bus.
 */
const holdReadings = (bus: EventBus): Held => {
  let last: ModelMemory | undefined;
  const rooms = new Map<string, ReportRoom>();
  bus.subscribe((event) => {
    if (event.type === 'memory.changed') {
      last = event.data.status;
    } else if (event.type === 'job.updated') {
      const job = event.data;
      const room =
        job.state === 'waiting_gpu' && job.waitingFor?.kind === 'room'
          ? reportRoomOf(job.waitingFor.room)
          : undefined;
      if (room === undefined) rooms.delete(job.id);
      else rooms.set(job.id, room);
    }
  });
  return {
    memory: () =>
      last === undefined
        ? { memory: null, reason: 'no-reading' }
        : { memory: reportMemoryOf(last) },
    rooms: () => rooms,
  };
};

/** What the gatherer reads, as the running studio knows it: its home in force, its hardware read, llama.cpp's build. */
const sourcesOf = (deps: ReportDeps, held: Held): ReportSources => ({
  dataDir: deps.config.dataDir,
  get engineHome() {
    return engineHomeOf(deps.settings.config(), deps.layout);
  },
  config: 'read',
  app: { version: deps.layout.version, build: deps.layout.build },
  table: TRANSFER_TABLE,
  hardware: async () => (await deps.router.readHardware()).facts,
  llamaBuild: async () => {
    const llama = (await deps.router.environment.status()).llama;
    return llama?.state === 'supplied' ? llama.build : undefined;
  },
  jobs: readReportJobs(deps.database.db),
  memory: held.memory,
  rooms: held.rooms,
  clock: systemClock,
});

/**
 * The reports served as downloads: each is found by its id for {@link REPORT_DOWNLOAD_TTL_MS} from when it was kept, however often
 * it is read, and its folder is removed when that life ends.
 */
export const makeReportDownloads = (log: Logger) => {
  const kept = new Map<string, string>();
  return {
    find: (id: string): { file: string; name: string } | undefined => {
      const file = kept.get(id);
      return file === undefined ? undefined : { file, name: basename(file) };
    },
    keep: (id: string, file: string): void => {
      kept.set(id, file);
      setTimeout(() => {
        kept.delete(id);
        void rm(dirname(file), { recursive: true, force: true }).catch((error: unknown) => {
          log.warn({ err: error }, 'a report past its life was not removed');
        });
      }, REPORT_DOWNLOAD_TTL_MS).unref();
    },
  };
};

/**
 * The `report` group: the support report as an act of its own, one at a time, beside any job, export or import (it reads files and
 * the studio's own connection to the database, never waits on them). Its progress goes out as `report.status`; a report asked from
 * another device is served from `<data>\run\report` for {@link REPORT_DOWNLOAD_TTL_MS}, then its file is removed.
 */
export const buildReport = (wiring: ReportDeps): ReportRoutes => {
  const deps = { ...wiring, log: wiring.log.child({ module: 'report' }) };
  const downloadsDir = join(deps.config.dataDir, ...DOWNLOADS_FOLDER);
  const downloads = makeReportDownloads(deps.log);
  // what a stop left waiting has no download any more: the folder is the report's own, and a report waits for this
  const cleared = rm(downloadsDir, { recursive: true, force: true }).catch((error: unknown) => {
    deps.log.warn({ err: error }, 'the reports left from the last run were not removed');
  });
  const sources = sourcesOf(deps, holdReadings(deps.bus));
  const { current, settle } = statusHolder<ReportStatus>({ state: 'idle' }, (data) => {
    deps.bus.publish({ type: 'report.status', data });
  });
  const run = async (folder: string, download: string | null): Promise<void> => {
    await cleared;
    const file = pathPairFromWindows(folder);
    try {
      const written = await writeReport(sources, folder, (done, total) => {
        settle({ state: 'running', file, bytes: total, bytesDone: done }, true);
      });
      if (download !== null) downloads.keep(download, written.file.win);
      settle({ state: 'done', file: written.file, bytes: written.bytes, download });
    } catch (error) {
      deps.log.warn({ err: error }, 'a support report failed');
      const reason = error instanceof Error ? error.message : String(error);
      settle({ state: 'failed', reason: reason || 'the report failed', cause: causeOf(error) });
      // its part is gone already; a download's own folder goes with it
      if (download !== null) await rm(folder, { recursive: true, force: true });
    }
  };
  return {
    reportPreview: () => previewReport(sources),
    reportExport: (input, context) => {
      const remote = callerIn(context).remote;
      if (remote && input.folder !== undefined) {
        throw new AppError(
          'FORBIDDEN',
          'Another device names no folder of this PC: its report comes as a download',
        );
      }
      if (current().state === 'running') {
        throw new AppError('CONFLICT', 'A report is being written', {
          details: { reason: 'running' },
        });
      }
      // the id is the download's only key: never guessed, never a counter
      const download = remote ? randomUUID() : null;
      const folder =
        download === null ? reportFolderOf(input.folder) : join(downloadsDir, download);
      settle({ state: 'running', file: pathPairFromWindows(folder), bytes: 0, bytesDone: 0 });
      void run(folder, download).catch((error: unknown) => {
        deps.log.warn({ err: error }, 'a failed report left its folder');
      });
      return current();
    },
    reportStatus: current,
    reportDownload: downloads.find,
  };
};
