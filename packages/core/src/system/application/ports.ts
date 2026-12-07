import type {
  DiskStatus,
  EngineStatus,
  GpuStatus,
  HardwareFacts,
  HardwareSummary,
  MaintenanceStatus,
  ID_PREFIXES,
  MemoryStatus,
  QueueStatus,
} from '@onart/contracts';

/** The time source of every use case: tests pass a fixed clock. */
export interface Clock {
  now(): Date;
}

/** An entity that has an ID: a key of contracts' `ID_PREFIXES` (`project`, `thread`, …). */
export type IdKind = keyof typeof ID_PREFIXES;

/** The ID of an entity of `kind`: its prefix, `_`, then random characters (`prj_…`). */
export type IdOf<K extends IdKind> = `${(typeof ID_PREFIXES)[K]}_${string}`;

/**
 * The ID source of every use case: `<prefix>_` plus
 * `ID_RANDOM_LENGTH` characters of `ID_ALPHABET`. Infra draws them from crypto randomness;
 * tests pass a sequential fake.
 */
export interface IdGen {
  next<K extends IdKind>(kind: K): IdOf<K>;
}

/**
 * Where the studio status reads its live parts: the engine supervisor, the queue's scheduler,
 * the GPU probe, the memory probe and the disk reader implement them. `gpu` and `disks` ask the machine, so
 * they are asynchronous and read on demand; `memory` is a cheap synchronous read.
 */
export interface StatusSources {
  engine(): EngineStatus;
  queue(): QueueStatus;
  /** Null when nvidia-smi is unavailable. */
  gpu(): Promise<GpuStatus | null>;
  /** The PC's RAM now; null when it cannot be read. */
  memory(): MemoryStatus | null;
  /** The user's «Обслуговування» now, or null when it is off. */
  maintenance(): MaintenanceStatus | null;
  /** The PC's CPU load in percent now; null when it cannot be read. */
  cpu(): number | null;
  disks(): Promise<DiskStatus[]>;
  /** What the PC runs locally, from the last read (never a fresh one); undefined until the first read has ended. */
  hardware(): Promise<HardwareSummary | undefined>;
}

/** Reads the GPU the way nvidia-smi sees it (infra); it never touches a process it lists. */
export interface GpuProbe {
  /** The GPU now, or null when nvidia-smi is missing, fails or lists no device. */
  read(): Promise<GpuStatus | null>;
}

/**
 * Reads what the PC is made of (infra: PowerShell for the adapters, nvidia-smi, `node:os`, the engine folder's drive). It
 * costs a second or two and is never asked on a hot path.
 */
export interface HardwareProbe {
  /** The facts now, or null when the read failed (nothing was learned, not «no GPU»). */
  read(): Promise<HardwareFacts | null>;
}

/** Reads the PC's RAM (infra: `node:os`); cheap enough to ask on every status request. */
export interface MemoryProbe {
  /** The machine's total and available physical memory, or null when the OS gives no usable reading. */
  read(): MemoryStatus | null;
}

/** Reads the PC's CPU load (infra: `node:os` `cpus()` times); cheap, sampled between calls. */
export interface CpuProbe {
  /** The share of non-idle CPU time since the previous read, 0–100, or null when there is no usable reading. */
  read(): number | null;
}

/** Free and total bytes of the volume that holds a path. */
interface DiskUsage {
  readonly freeBytes: number;
  readonly totalBytes: number;
}

/** Reads the free space of a volume (infra: `fs.statfs`). */
export interface DiskProbe {
  /** @throws {Error} when the path does not exist or the volume cannot be read. */
  usage(path: string): Promise<DiskUsage>;
}

/**
 * Timers as a port, so scheduler tests move time by hand. The timer
 * must not keep the process alive.
 */
export interface Timers {
  /** Runs `run` once after `ms`; the returned function cancels it (and is safe to call twice). */
  after(ms: number, run: () => void): () => void;
}
