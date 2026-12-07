import { z } from 'zod';

import { FitTierSchema } from './fit.ts';
import { TimestampSchema } from './ids.ts';
import { QueueStatusSchema } from './job.ts';
import { EngineKindSchema, ModelIdSchema } from './manifest.ts';
import { ModelVariantIdSchema } from './manifest-sources.ts';
import { EngineStateSchema, MemoryStatusSchema } from './memory.ts';

/** The liveness answer: the server is up, which version and which build it runs. */
export const HealthSchema = z.object({
  ok: z.literal(true),
  version: z.string().min(1),
  /**
   * The build id: `<version>+<UTC stamp>` written by the bundle script into the
   * layout marker, `dev` when run from the repo. The shell compares it with its own, so a
   * server of another build (an upgrade left the old one running) is shown, not silently used.
   * Absent on an older server: it still counts as Onart (`onart down` must reach it).
   */
  build: z.string().min(1).optional(),
  /**
   * The id of the interface this server serves under `/app/` (the stamp of its `build.json`): the build it pinned at its start, so
   * a page of another build reloads. Only `GET /health` carries it; absent while no interface is built, and on a server that does not pin.
   */
  web: z.string().min(1).optional(),
  /**
   * A short hash of the studio's data folder (resolved, lower-cased): two copies of Onart on one PC answer `/health` on the same
   * port, and a launcher joins only the studio whose key is its own. Absent on an older server, which then counts as the
   * launcher's own.
   */
  dataKey: z.string().min(1).optional(),
  /** The server's own PID: the launcher matches it against its PID file. */
  pid: z.int().positive(),
});
/** The liveness answer. */
export type Health = z.infer<typeof HealthSchema>;

/**
 * Why `studio up` (the launcher) could not hand over a running studio; the `reason` key of the
 * error's `details`. The shell picks its error window by it; `onart` just prints it.
 * `migration-failed`: the first start after an update could not migrate the database; the update's copies were put back.
 * `timeout`: a server this launcher started never answered and was stopped. `busy`: nothing was
 * stopped; another launcher holds the start lock, or a recorded server runs but does not answer.
 * `other-copy`: the studio on the port serves another data folder (another copy of Onart runs); it is left as it is.
 */
export const LAUNCH_FAILURE_REASONS = [
  'port-held',
  'port-answers',
  'database-newer',
  'migration-failed',
  'timeout',
  'busy',
  'exited',
  'other-copy',
] as const;
/** One reason `studio up` failed. */
export type LaunchFailureReason = (typeof LAUNCH_FAILURE_REASONS)[number];

/**
 * The `details` of a failed `studio up`: the reason plus what the launcher knew (all optional;
 * other keys are kept). `pid` and `exePath` name the foreign holder of the port, `status` the
 * HTTP answer of a non-Onart server, `log` the server's console log.
 */
export const LaunchFailureDetailsSchema = z.looseObject({
  reason: z.enum(LAUNCH_FAILURE_REASONS),
  port: z.int().optional(),
  pid: z.int().optional(),
  exePath: z.string().nullable().optional(),
  status: z.int().optional(),
  log: z.string().optional(),
});
/** The `details` of a failed `studio up`. */
export type LaunchFailureDetails = z.infer<typeof LaunchFailureDetailsSchema>;

/**
 * The engine at a glance. `model` is always `null`: what is in VRAM is the scheduler's belief and rides
 * `QueueStatus.loaded`, which clients read instead.
 */
export const EngineStatusSchema = z.object({
  kind: EngineKindSchema,
  state: EngineStateSchema,
  model: ModelIdSchema.nullable(),
  pid: z.int().positive().optional(),
  port: z.int().positive().optional(),
  /** One human line, e.g. why it failed. */
  message: z.string().optional(),
});
/** The engine at a glance. */
export type EngineStatus = z.infer<typeof EngineStatusSchema>;

/** One graphics card the studio reads: nvidia-smi lists every NVIDIA card, the engine lists what it sees (AMD, Intel). */
export const GpuCardSchema = z.object({
  /** The card's place in the reading's order: nvidia-smi's index, or the engine's device index. */
  index: z.int().nonnegative(),
  name: z.string(),
  totalMb: z.int().nonnegative(),
  freeMb: z.int().nonnegative(),
  /** The card's uuid where the reading gives one (nvidia-smi does, the engine does not). */
  uuid: z.string().min(1).optional(),
});
/** One graphics card the studio reads. */
export type GpuCard = z.infer<typeof GpuCardSchema>;

/**
 * The GPU as nvidia-smi sees it (on AMD and Intel, as the engine's own device list does). Foreign processes are only listed,
 * never touched; per-process VRAM is not available under WDDM. This is the diffusion card's reading: the card the engine
 * draws on, never a sum of cards.
 */
export const GpuStatusSchema = z.object({
  name: z.string(),
  totalMb: z.int().nonnegative(),
  freeMb: z.int().nonnegative(),
  foreign: z.array(z.object({ pid: z.int().positive(), name: z.string() })),
  /**
   * The GPU's compute load in percent now (`utilization.gpu`); null when the driver prints no figure, absent
   * from an older studio.
   */
  utilizationPct: z.int().min(0).max(100).nullable().optional(),
  /**
   * Every card the reading saw, the diffusion card first; what a probe hands up so `system.status` can list them (it lifts
   * the list into its own `cards`). Absent from a reading that knows one card only by its figures.
   */
  cards: z.array(GpuCardSchema).optional(),
});
/** The GPU as nvidia-smi sees it. */
export type GpuStatus = z.infer<typeof GpuStatusSchema>;

/**
 * Free space of one drive that holds studio data or a project's output root. `holds` names
 * what lives there (`data`, project slugs); `low` is set under 5 GB.
 */
export const DiskStatusSchema = z.object({
  /** The drive letter with its colon, e.g. `E:`. */
  drive: z.string().regex(/^[A-Z]:$/),
  holds: z.array(z.string().min(1)),
  freeMb: z.int().nonnegative(),
  totalMb: z.int().nonnegative(),
  low: z.boolean(),
});
/** Free space of one drive. */
export type DiskStatus = z.infer<typeof DiskStatusSchema>;

/**
 * The torch builds the engine install knows, one per kind of GPU: `cu130` and `cu126` for NVIDIA (the newer and the older
 * driver), `rocm` for AMD, `xpu` for Intel Arc and `cpu` for a PC with no GPU a build fits.
 */
export const TORCH_BUILD_IDS = ['cu130', 'cu126', 'rocm', 'xpu', 'cpu'] as const;
/** One torch build. */
export const TorchBuildSchema = z.enum(TORCH_BUILD_IDS);
/** One torch build. */
export type TorchBuild = z.infer<typeof TorchBuildSchema>;
/** The build of NVIDIA's current CUDA, and of every engine installed before the builds were told apart. */
export const DEFAULT_TORCH_BUILD: TorchBuild = 'cu130';

/** What torch drives: `cuda` (NVIDIA), `hip` (AMD, through torch's `cuda` interface) or `xpu` (Intel). */
export const TORCH_DEVICE_KINDS = ['cuda', 'hip', 'xpu'] as const;

/**
 * The device the install's torch check found and ran a tiny operation on. `name` and `totalMb` are unread only in a record
 * written before the check printed them.
 */
export const TorchDeviceSchema = z.object({
  kind: z.enum(TORCH_DEVICE_KINDS),
  name: z.string().nullable(),
  totalMb: z.int().nonnegative().nullable(),
});
/** The device the install's torch check ran on. */
export type TorchDevice = z.infer<typeof TorchDeviceSchema>;

/** Blackwell and newer NVIDIA cards: compute capability 10 and above (CUDA 12.8 kernels, the 4-bit float formats). */
export const BLACKWELL_COMPUTE_CAP = 10;

/** The maker of a video adapter, read from its PCI vendor id (never from its name). */
export const HARDWARE_VENDORS = ['nvidia', 'amd', 'intel', 'other'] as const;
/** The maker of a video adapter. */
export type HardwareVendor = (typeof HARDWARE_VENDORS)[number];

/**
 * One video adapter of the PC. `vramMb` is the dedicated memory, null when no source gave it; `integrated` is an AMD or Intel
 * adapter with under 2 GiB of its own; `driver` is the driver's version as the maker prints it; `computeCap` is the NVIDIA
 * compute capability (8.6), null for every other vendor and when unread.
 */
export const HardwareGpuSchema = z.object({
  vendor: z.enum(HARDWARE_VENDORS),
  name: z.string(),
  vramMb: z.int().nonnegative().nullable(),
  integrated: z.boolean(),
  driver: z.string().nullable(),
  computeCap: z.number().positive().nullable(),
});
/** One video adapter of the PC. */
export type HardwareGpu = z.infer<typeof HardwareGpuSchema>;

/** What the PC is made of that decides what runs locally; the build and the tiers are judged from it, never stored. */
export const HardwareFactsSchema = z.object({
  /** The adapters that can draw; basic and remote adapters are left out. Empty off Windows and when there is none. */
  gpus: z.array(HardwareGpuSchema),
  ramMb: z.int().nonnegative().nullable(),
  os: z.object({
    platform: z.string(),
    release: z.string(),
    /** The Windows build number (22000 and up is Windows 11); null off Windows. */
    build: z.int().nonnegative().nullable(),
  }),
  /** The drive the engine folder lies on and its free space; null when it could not be read. */
  engineDisk: z.object({ drive: z.string().min(1), freeMb: z.int().nonnegative() }).nullable(),
});
/** What the PC is made of that decides what runs locally. */
export type HardwareFacts = z.infer<typeof HardwareFactsSchema>;

/**
 * A fact worth saying beside the tier. `unverified`: the vendor's GPUs have not been tried with Onart; `old-driver`: the NVIDIA
 * driver is why a newer torch build is not used; `needs-windows-11`: the AMD GPU runs only on Windows 11.
 */
export const HARDWARE_WARNINGS = ['unverified', 'old-driver', 'needs-windows-11'] as const;
/** A fact worth saying beside the tier. */
export type HardwareWarning = (typeof HARDWARE_WARNINGS)[number];

/**
 * How well this PC runs diffusion models locally: `good` when half or more of the models fit its GPU memory, `small` when
 * only the smaller ones do, `none` when nothing runs locally (no usable GPU, or no model fits even with RAM's help) and
 * `unknown` when the facts or the GPU's memory are not read (it says nothing).
 */
export const LOCAL_TIERS = ['good', 'small', 'none', 'unknown'] as const;
/** How well this PC runs diffusion models locally. */
export type LocalTier = (typeof LOCAL_TIERS)[number];

/** The adapter the torch build is chosen for. */
const HardwareDeviceSchema = z.object({ vendor: z.enum(HARDWARE_VENDORS), name: z.string() });

/**
 * The short read of the hardware (`system.status.hardware`): the torch build the engine runs or would be installed with, the
 * tier, the memory the models are judged against (null when unread or none), the adapter the build is for and the warnings.
 */
export const HardwareSummarySchema = z.object({
  build: TorchBuildSchema,
  tier: z.enum(LOCAL_TIERS),
  budgetMb: z.int().nonnegative().nullable(),
  device: HardwareDeviceSchema.nullable(),
  warnings: z.array(z.enum(HARDWARE_WARNINGS)),
});
/** The short read of the hardware. */
export type HardwareSummary = z.infer<typeof HardwareSummarySchema>;

/** How one local diffusion model runs here: the variant of its big file judged and how that variant fits. */
export const ModelFitSchema = z.object({
  model: ModelIdSchema,
  variant: ModelVariantIdSchema,
  fit: FitTierSchema,
});
/** How one local diffusion model runs here. */
export type ModelFit = z.infer<typeof ModelFitSchema>;

/** The whole read (`system.hardware`): the summary, the facts it comes from (null when the read failed) and every model's fit. */
export const HardwareReportSchema = HardwareSummarySchema.extend({
  facts: HardwareFactsSchema.nullable(),
  models: z.array(ModelFitSchema),
});
/** The whole read of the hardware. */
export type HardwareReport = z.infer<typeof HardwareReportSchema>;

/** Input of `system.hardware`: `refresh` reads the PC again (a PowerShell call, 1-3 s) unless it was read in the last seconds. */
export const HardwareInputSchema = z.strictObject({ refresh: z.boolean().optional() }).optional();
/** Input of `system.hardware`. */
export type HardwareInput = z.infer<typeof HardwareInputSchema>;

/**
 * The user's «Обслуговування» as agents read it: `message` is his words (maybe empty). Present in `system.status` only
 * while the switch is on.
 */
const MaintenanceStatusSchema = z.strictObject({ message: z.string() });
/** The user's «Обслуговування» as agents read it. */
export type MaintenanceStatus = z.infer<typeof MaintenanceStatusSchema>;

/** The studio at a glance: `system.status` and `onart status`. */
export const SystemStatusSchema = z.object({
  version: z.string().min(1),
  startedAt: TimestampSchema,
  engine: EngineStatusSchema,
  queue: QueueStatusSchema,
  /** Null when nvidia-smi is unavailable. */
  gpu: GpuStatusSchema.omit({ cards: true }).nullable(),
  /**
   * Every graphics card the studio reads, the diffusion card first (the one `gpu` and the budget are about); absent when the
   * reading lists none, and from a studio older than this field (optional, like `cpuLoadPct`).
   */
  cards: z.array(GpuCardSchema).optional(),
  /** The PC's RAM; null when it cannot be read, and for an older studio. */
  memory: MemoryStatusSchema.nullable().default(null),
  /**
   * The PC's CPU load in percent: the share of non-idle time over the last seconds, from `os.cpus()` times
   * sampled between polls; null when it cannot be read, absent from an older studio (optional, not a default, so
   * the status literals of other packages' fakes stay valid).
   */
  cpuLoadPct: z.int().min(0).max(100).nullable().optional(),
  /**
   * The studio is on maintenance: agents' submits are refused with `MAINTENANCE`; null when it is not, absent from a
   * older studio (optional, like `cpuLoadPct`, so other packages' status literals stay valid).
   */
  maintenance: MaintenanceStatusSchema.nullable().optional(),
  /**
   * What the PC runs locally (the cached read; never a fresh one, so the poll stays cheap). Absent until the first read after the
   * start has ended and from a studio older than this field (optional, like `cpuLoadPct`).
   */
  hardware: HardwareSummarySchema.optional(),
  /** Free space per drive of the data dir and the output roots; empty when it cannot be read. */
  disks: z.array(DiskStatusSchema),
});
/** The studio at a glance. */
export type SystemStatus = z.infer<typeof SystemStatusSchema>;

/**
 * Input of `system.shutdown`: while the anonymous session lives the studio refuses to stop (`CONFLICT`, reason
 * `anonymous`) unless `force`, because a stop purges the frames the user has not kept. Absent: no force.
 * `reason: 'other-copy'`: another copy of Onart asks this one to make way. It is never forced and it is refused while the studio
 * works (`CONFLICT`, reason `busy`, the holds in `details.holds`); otherwise the studio says `stopping` with the reason in
 * `update.status` for {@link OTHER_COPY_NOTICE_MS}, so its window closes with it, and then stops.
 */
export const ShutdownInputSchema = z
  .strictObject({ force: z.boolean().optional(), reason: z.literal('other-copy').optional() })
  .optional();
/** Input of `system.shutdown`. */
export type ShutdownInput = z.infer<typeof ShutdownInputSchema>;
/** Why a stop was asked by something other than the user's own quit. */
export type ShutdownReason = NonNullable<NonNullable<ShutdownInput>['reason']>;

/**
 * How long a studio asked to stop by another copy says `stopping` before it stops: the app window looks every 2 s, so it hears the
 * word and closes with the studio. Under the launcher's whole stop grace.
 */
export const OTHER_COPY_NOTICE_MS = 5000;

/** The answer of `system.shutdown`: the server stops right after it is sent. */
export const ShutdownResultSchema = z.object({
  stopping: z.literal(true),
  /** The PID that is exiting, so the caller can wait for it. */
  pid: z.int().positive(),
});
/** The answer of `system.shutdown`. */
export type ShutdownResult = z.infer<typeof ShutdownResultSchema>;

/**
 * Input of `system.switchDataFolder`: the folder the studio serves from now on, as the data-folder judge resolved it. Only the
 * shell calls it; the folder is judged again by the server.
 */
export const SwitchDataFolderInputSchema = z.strictObject({
  dataDir: z.string().trim().min(1).max(1024),
});
/** Input of `system.switchDataFolder`. */
export type SwitchDataFolderInput = z.infer<typeof SwitchDataFolderInputSchema>;

/** The answer of `system.switchDataFolder`: the studio now serves `dataDir`, in the same process. */
export const SwitchDataFolderResultSchema = z.object({
  switched: z.literal(true),
  dataDir: z.string().min(1),
});
/** The answer of `system.switchDataFolder`. */
export type SwitchDataFolderResult = z.infer<typeof SwitchDataFolderResultSchema>;

/** The answer of `system.free`: the models that were unloaded from VRAM (empty when none was loaded). */
export const FreeResultSchema = z.object({ freed: z.array(ModelIdSchema) });
/** The answer of `system.free`. */
export type FreeResult = z.infer<typeof FreeResultSchema>;

/** Input of `system.load`: the model to load into VRAM (the server refuses a call that names none). */
export const LoadInputSchema = z.strictObject({ model: ModelIdSchema.optional() });
/** Input of `system.load`. */
export type LoadInput = z.infer<typeof LoadInputSchema>;

/** The answer of `system.load`: the model that is now in VRAM. */
export const LoadResultSchema = z.object({ loaded: ModelIdSchema });
/** The answer of `system.load`. */
export type LoadResult = z.infer<typeof LoadResultSchema>;

/** The answer of `system.stopEngine`: the engines that were stopped (the next job restarts them). */
export const StopEngineResultSchema = z.object({ stopped: z.array(EngineKindSchema) });
/** The answer of `system.stopEngine`. */
export type StopEngineResult = z.infer<typeof StopEngineResultSchema>;

/** The answer of `system.startEngine`: the engines that are running now (started, or already up). */
export const StartEngineResultSchema = z.object({ started: z.array(EngineKindSchema) });
/** The answer of `system.startEngine`. */
export type StartEngineResult = z.infer<typeof StartEngineResultSchema>;

/**
 * `<data-dir>/run/studio.pid`: the server the launcher started, by the facts that tell it apart
 * from a later process that reuses the PID. The CLI reads `port` from it to find the studio.
 */
export const StudioRecordSchema = z.object({
  pid: z.int().positive(),
  startedAt: z.iso.datetime(),
  exePath: z.string().min(1),
  port: z.int().min(1).max(65_535),
});
/** The launcher's record of the server it started. */
export type StudioRecord = z.infer<typeof StudioRecordSchema>;

/** The record a `studio.pid` file's text holds; undefined for text that is not one (every reader takes that as no record). */
export const parseStudioRecord = (text: string): StudioRecord | undefined => {
  try {
    const parsed = StudioRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    // Not JSON: a half-written or foreign file is no record.
    return undefined;
  }
};
