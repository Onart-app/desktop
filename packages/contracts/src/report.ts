import { z } from 'zod';

import { BytesSchema } from './download.ts';
import { TimestampSchema } from './ids.ts';
import {
  EngineStateSchema,
  MemoryPlaceSchema,
  MemoryRoleSchema,
  ResidencyStateSchema,
  RoomHolderSchema,
  RoomSchema,
} from './memory.ts';
import { PathPairSchema } from './paths.ts';
import { FolderPathSchema } from './settings.ts';
import { HardwareFactsSchema } from './system.ts';

/**
 * The support report: one zip a friend who met a fault sends on. It holds `report.json` ({@link ReportFileSchema}: the versions,
 * the hardware, the recent jobs and the list of what it holds) and `logs/<name>`, each log of the app as kept. No key, no picture and
 * no prompt goes in; the paths of his folders stay.
 */
export const REPORT_FORMAT = 'onart-report';

/** The layout version of `report.json`. */
export const REPORT_VERSION = 1;

/** The name a report file starts with: `Onart-report-<YYYY-MM-DD-HHMM>.zip`, numbered when that name is taken. */
export const REPORT_FILE_STEM = 'Onart-report';

/** The most of one log family (a log with its rotated copies) a report keeps: its newest bytes; the older part is cut. */
export const REPORT_LOG_BYTES = 8 * 1024 * 1024;

/** The most a whole report file weighs. */
export const REPORT_MAX_BYTES = 64 * 1024 * 1024;

/** How far back the report's jobs reach, in days, and how many it lists at most (the newest first). */
export const REPORT_JOB_DAYS = 7;
/** The most jobs a report lists. */
export const REPORT_JOBS_MAX = 500;

/** The path a device that asked without a folder downloads its report from, for the report's short life: `GET /report/<download id>`. */
export const REPORT_DOWNLOAD_PATH = '/report';

/** The parts of Onart that write a log, as the report's list names them. */
export const REPORT_LOG_PARTS = [
  'studio',
  'shell',
  'launcher',
  'engine',
  'assistant',
  'installer',
] as const;
/** A part of Onart that writes a log. */
export type ReportLogPart = (typeof REPORT_LOG_PARTS)[number];

/** One log family in the report: the files it holds under `logs/`, what the family weighs on disk, what was kept, and whether it was cut. */
export const ReportLogSchema = z.object({
  /** The family's name (`studio`, `console`, `engine`, `llm`, `mcp`, `web`, `shell`, `uninstall`). */
  family: z.string().min(1),
  part: z.enum(REPORT_LOG_PARTS),
  /** The entries under `logs/`, oldest first. */
  files: z.array(z.string().min(1)),
  /** The family's bytes on disk, every copy. */
  bytes: BytesSchema,
  /** The newest bytes the report keeps of it. */
  kept: BytesSchema,
  /** True when the older part was left out (the family is over {@link REPORT_LOG_BYTES}, or the file's bound was reached). */
  cut: z.boolean(),
  /** The lines left out because they may carry prompt text (the assistant's log); absent before the file is written. */
  withheld: z.int().nonnegative().optional(),
});
/** One log family in the report. */
export type ReportLog = z.infer<typeof ReportLogSchema>;

/** The versions of what runs: Onart, the engine (ComfyUI, Python, torch, CUDA), llama.cpp and the GPU driver; null for what is not known. */
export const ReportVersionsSchema = z.object({
  app: z.string().min(1),
  build: z.string().min(1),
  comfyui: z.object({ tag: z.string().nullable(), commit: z.string().nullable() }).nullable(),
  python: z.string().nullable(),
  torch: z.string().nullable(),
  cuda: z.string().nullable(),
  /** llama.cpp's build number. */
  llama: z.int().positive().nullable(),
  driver: z.string().nullable(),
});
/** The versions of what runs. */
export type ReportVersions = z.infer<typeof ReportVersionsSchema>;

/**
 * The room a job's gate judged: what it needed, what was free, who held the card and why no room could be made (`note`). The
 * figures of `Room` (`memory.status`'s refusals) without its offload flag; the holders name programs, never a path.
 */
export const ReportRoomSchema = RoomSchema.pick({
  needMb: true,
  freeMb: true,
  holders: true,
  note: true,
});
/** The room a job's gate judged. */
export type ReportRoom = z.infer<typeof ReportRoomSchema>;

/** One recent job: its state, model, mode, times and error. Never its prompt or request. */
export const ReportJobSchema = z.object({
  id: z.string().min(1),
  state: z.string().min(1),
  model: z.string(),
  mode: z.string(),
  createdAt: z.string().min(1),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  /**
   * The room the job's gate judged last: set for a job waiting for room (the studio's live reading) and for a job that failed for it
   * (the refusal it stored). A job never judged has none; a reader of an older report ignores it.
   */
  room: ReportRoomSchema.optional(),
});
/** One recent job. */
export type ReportJob = z.infer<typeof ReportJobSchema>;

/** How many jobs the report lists, how many of them failed, and over how many days. */
export const ReportJobCountSchema = z.object({
  count: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  days: z.int().positive(),
});

/** What a report holds, listed before it is written: the logs with their cuts, the versions, the hardware, the jobs' count and the file's weight. */
export const ReportPreviewSchema = z.object({
  logs: z.array(ReportLogSchema),
  versions: ReportVersionsSchema,
  /** The PC's hardware; null when it could not be read. */
  hardware: HardwareFactsSchema.nullable(),
  jobs: ReportJobCountSchema,
  /** The file's weight: at most {@link REPORT_MAX_BYTES}. */
  bytes: BytesSchema,
});
/** What a report holds. */
export type ReportPreview = z.infer<typeof ReportPreviewSchema>;

/** A report written: where, its weight and what it holds (what `onart report` prints). */
export const ReportWrittenSchema = ReportPreviewSchema.extend({ file: PathPairSchema });
/** A report written. */
export type ReportWritten = z.infer<typeof ReportWrittenSchema>;

/** Whether the report's `config.json` could be read: a file that is missing or broken is `unreadable`, and the report goes on without it. */
export const REPORT_CONFIG_STATES = ['read', 'unreadable'] as const;
/** Whether `config.json` could be read. */
export type ReportConfigState = (typeof REPORT_CONFIG_STATES)[number];

/** One memory part as the report lists it: its name, role, state, place and sizes. No file, no key, no path. */
export const ReportMemoryPartSchema = z.object({
  role: MemoryRoleSchema,
  /** The model's display name; null when it was withheld. */
  name: z.string().nullable(),
  state: ResidencyStateSchema,
  place: MemoryPlaceSchema.nullable(),
  sizeMb: z.int().nonnegative().nullable(),
  vramMb: z.int().nonnegative().nullable(),
  ramMb: z.int().nonnegative().nullable(),
  /** A job or a helper task holds it now. */
  inUse: z.boolean(),
  /** The room of its last refused load. */
  room: ReportRoomSchema.optional(),
  /** The code of the failure of its last load or move. */
  errorCode: z.string().optional(),
});
/** One memory part as the report lists it. */
export type ReportMemoryPart = z.infer<typeof ReportMemoryPartSchema>;

/**
 * The studio's last memory reading at the report's moment (`memory.status`'s answer, cut to what a cause is read from): the card's
 * and the PC's totals and what is free, who holds them (other programs by process name), and the parts with their places and sizes.
 */
export const ReportMemorySchema = z.object({
  at: TimestampSchema,
  /** False while the reading was an old one (the card or the engine did not answer). */
  fresh: z.boolean(),
  gpu: z
    .object({
      totalMb: z.int(),
      freeMb: z.int(),
      onartMb: z.int(),
      othersMb: z.int(),
      holders: z.array(RoomHolderSchema),
    })
    .nullable(),
  ram: z
    .object({
      totalMb: z.int().nonnegative(),
      freeMb: z.int().nonnegative(),
      onartMb: z.int().nonnegative(),
      modelsMb: z.int().nonnegative(),
      othersMb: z.int().nonnegative(),
      holders: z.array(RoomHolderSchema),
    })
    .nullable(),
  engine: EngineStateSchema.nullable(),
  parts: z.array(ReportMemoryPartSchema),
});
/** The studio's last memory reading in a report. */
export type ReportMemory = z.infer<typeof ReportMemorySchema>;

/** Why a report holds no memory reading: it was written without a running studio, or the studio had read none yet. */
export const REPORT_MEMORY_REASONS = ['no-studio', 'no-reading'] as const;
/** Why a report holds no memory reading. */
export type ReportMemoryReason = (typeof REPORT_MEMORY_REASONS)[number];

/** The memory reading a report is written over: the last one the studio held, or null with the reason. */
export type ReportMemoryReading =
  | { readonly memory: ReportMemory; readonly reason?: undefined }
  | { readonly memory: null; readonly reason: ReportMemoryReason };

/** `report.json`, the report's last entry (written once the logs' withheld lines are counted). */
export const ReportFileSchema = z.object({
  format: z.literal(REPORT_FORMAT),
  version: z.int().positive(),
  /** ISO time it was written. */
  createdAt: z.string().min(1),
  /** Whether the data folder's `config.json` could be read: a studio that does not start may have none that does. */
  config: z.enum(REPORT_CONFIG_STATES),
  /** The name of the PC. */
  pc: z.string(),
  versions: ReportVersionsSchema,
  hardware: HardwareFactsSchema.nullable(),
  /** The days the jobs reach back. */
  days: z.int().positive(),
  jobs: z.array(ReportJobSchema),
  logs: z.array(ReportLogSchema),
  /**
   * The studio's last memory reading when the report was written; null when it held none (`memoryReason` says why). Absent in a
   * report of an older studio: `version` stays 1, a reader of it ignores the field.
   */
  memory: ReportMemorySchema.nullable().optional(),
  memoryReason: z.enum(REPORT_MEMORY_REASONS).optional(),
});
/** `report.json`. */
export type ReportFile = z.infer<typeof ReportFileSchema>;

/** Input of `report.export`: the folder the file is written to; the PC's Downloads when absent (another device names none). */
export const ReportExportInputSchema = z.strictObject({
  folder: FolderPathSchema.optional(),
});
/** Input of `report.export`. */
export type ReportExportInput = z.input<typeof ReportExportInputSchema>;

/** Why a report failed: no `room` on the drive, a file that could not be `read`, or the file that could not be `write`n. */
export const REPORT_CAUSES = ['room', 'read', 'write'] as const;
/** Why a report failed. */
export type ReportCause = (typeof REPORT_CAUSES)[number];

/**
 * Where the report stands: `idle` until one started after the studio did; `running` with the bytes written of the total; `done` with
 * the file and its weight, and `download` when the device that asked named no folder of the PC (it fetches the file from
 * {@link REPORT_DOWNLOAD_PATH}); `failed`, which left no file behind.
 */
export const ReportStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({
    state: z.literal('running'),
    /** The folder the file is being written into (its name is chosen when the write begins). */
    file: PathPairSchema,
    bytes: BytesSchema,
    bytesDone: BytesSchema,
  }),
  z.object({
    state: z.literal('done'),
    file: PathPairSchema,
    bytes: BytesSchema,
    /** The id `GET /report/<id>` serves the file by while its life lasts; null for a file written to a folder of the PC. */
    download: z.string().min(1).nullable(),
  }),
  z.object({
    state: z.literal('failed'),
    /** One human English line; the SPA words `cause` itself. */
    reason: z.string().min(1),
    cause: z.enum(REPORT_CAUSES),
  }),
]);
/** Where the report stands. */
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

/**
 * Whether a line of the assistant's log may carry text a user wrote: llama-server echoes a request (or the template and the model's
 * output it failed on) in an exception, a parse error or a verbose dump. Its ordinary lines (timings, slots, loading) hold none.
 */
const PROMPT_BEARING =
  /got exception|"(?:content|messages|prompt)"\s*:|\bprompt\s*=\s*['"]|failed to parse|parse error/i;

/** What stands where a line of the assistant's log that may carry prompt text was (`onart logs`, the report). */
export const WITHHELD_LINE = '[line withheld: it may carry prompt text]';

/** Whether a line of the assistant's log is withheld from what leaves the PC: it may carry a prompt's text. */
export const mayCarryPrompt = (line: string): boolean => PROMPT_BEARING.test(line);
