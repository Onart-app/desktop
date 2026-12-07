import type { ProcessFacts } from '../../processes/index.ts';
import type { Scheduler } from '../../queue/index.ts';

// The ports of the module that runs the studio's own llama-server. They
// are written first so `core/llm-runtime` (the supervisor), `core/llm-hub` and `infra/llm` can be built side by side.
// Not declared here: `ProcessInfo` and `PortOwner` (the machine's process table, from `core/engines`), `GpuProbe` and
// `MemoryProbe` (`core/system`), and a sleep function (`(ms) => Promise<void>`, the same shape as the engines'
// `Sleep`). The GPU lease is the scheduler's own `withGpu`, named below.

/** The scheduler's GPU lease: runs an LLM task while it holds the GPU lane (`queue/scheduler-lease.ts`). */
export type GpuLease = Scheduler['withGpu'];

/** The scheduler's `relabelLease`, as the runtime renames its waiting `load` lease. */
export type GpuRelabel = Scheduler['relabelLease'];

/** A model root the scan reads: the folder and whether the studio may write into it (Comfy Desktop's are read-only). */
export interface LlmRoot {
  readonly path: string;
  readonly readOnly: boolean;
}

/** What to start: the real exe (a test passes a fake), its arguments from the pure builder, and the file for its output. */
export interface LlmLaunch {
  /** Absolute path of `llama-server.exe` (`<llama home>\llama-server.exe`), or of a fake in tests. */
  readonly exe: string;
  /** The arguments of `args.ts`, paths absolute. */
  readonly args: readonly string[];
  /** Absolute path of `data/logs/llm.log`: stdout and stderr are appended to it. */
  readonly logFile: string;
  /**
   * The folder the arguments name for `--slot-save-path`, which must exist when the server reads them: the launcher makes it
   * before the spawn and removes it, empty, when the process ends. Absent: the arguments name none.
   */
  readonly slotDir?: string | undefined;
}

/** A running llama-server process we started. */
export interface LlmProcessHandle {
  readonly pid: number;
  /** Settles when the process ended; `code` is null when a signal or a kill ended it. Never rejects. */
  exited(): Promise<{ readonly code: number | null }>;
}

/** What a start gives back. */
export interface LlmStarted {
  readonly handle: LlmProcessHandle;
  /** The process as Windows describes it right after the spawn: what `llm.json` records and a kill re-checks. */
  readonly facts: ProcessFacts;
  /** The size of `logFile` before this run wrote to it: failure words are read from here on. */
  readonly logOffset: number;
}

/**
 * Spawns llama-server (infra: hidden, detached from the studio's console, output appended to the log file, rotated at
 * start above 10 MB). It resolves once the process exists, not when the model is loaded — {@link LlmProbe} says that.
 * @throws {Error} when the exe cannot be spawned (a missing file is the supervisor's `no-engine` before it ever gets here).
 */
export interface LlmLauncher {
  start(launch: LlmLaunch): Promise<LlmStarted>;
  /**
   * Keeps the log of a server this studio did not spawn but holds (a crashed studio's, which could not be ended) within its size
   * bound while it lives, as a spawned one's is. Absent where nothing is written to a log.
   */
  keepLog?(logFile: string, pid: number): void;
}

/** What `GET /health` says: `ready` (200), `loading` (503, the model is still loading) or `down` (no answer). */
export type LlmHealth = 'ready' | 'loading' | 'down';

/** Asks a llama-server on a port whether it serves requests. Never throws: a refused connection is `down`. */
export interface LlmProbe {
  health(port: number, signal?: AbortSignal): Promise<LlmHealth>;
}

/**
 * `data/run/llm.json`: the llama-server this data dir started, by the facts that identify it. A process is
 * ours only if this record says so; any other listener on the port range is foreign and is never touched.
 */
export interface LlmRecord {
  readonly pid: number;
  readonly facts: ProcessFacts;
  readonly port: number;
  /** The installed id of the model the process runs. */
  readonly model: string;
  /** UTC ISO-8601 with milliseconds. */
  readonly startedAt: string;
  /** The log file's size when this run started. */
  readonly logOffset: number;
}

/** What a start that reached `ready` measured about one model file: kept with the file until the file goes. */
export interface LlmLoadRecord {
  /** How long the start took to `/health` 200, ms. */
  readonly loadMs: number;
  /** The VRAM the model took, MB: the free VRAM before the spawn less the free VRAM at `ready`; absent without a GPU reading or for a CPU model. */
  readonly deltaMb?: number | undefined;
}

/**
 * Where the per-file load memory is kept (infra: `data/cache/llm-loads.json`), by the model's installed id (its file's path
 * under the `llm` folder). A missing or broken file loads as `{}`; `save` replaces the whole table. The runtime drops the
 * entries of files that are gone at its next listing.
 */
export interface LlmLoadCache {
  load(): Promise<Readonly<Record<string, LlmLoadRecord>>>;
  save(records: Readonly<Record<string, LlmLoadRecord>>): Promise<void>;
}

/** Reads and writes the record. A broken or missing record reads as `undefined`. `clear` leaves an empty record. */
export interface LlmRecordStore {
  read(): Promise<LlmRecord | undefined>;
  write(record: LlmRecord): Promise<void>;
  clear(): Promise<void>;
}

/** Reads the end of `llm.log` for the failure words. */
export interface LlmLogReader {
  /**
   * Up to `maxBytes` of text from byte `fromOffset` of `file` to its end (the last `maxBytes` of that span when it is
   * longer); `''` when the file is missing or shorter than `fromOffset`.
   */
  tail(file: string, fromOffset: number, maxBytes: number): Promise<string>;
}

/** One `.gguf` file found under a model root's `llm` folder. */
export interface LlmFileEntry {
  /** Absolute path. */
  readonly path: string;
  /** The path under the root's `llm` folder, forward slashes: `Qwen3.5-4B-Q6_K.gguf`, `hf/unsloth/…/x.gguf`. */
  readonly id: string;
  readonly bytes: number;
  /** Last write time, epoch ms: with `bytes` it tells a changed file from the one already read. */
  readonly mtimeMs: number;
  readonly root: LlmRoot;
}

/**
 * The files of the installed models (infra: the filesystem). Nothing here is ever written or deleted by the studio's
 * catalog.
 */
export interface LlmFiles {
  /** Every `.gguf` under `<root>\llm\**` of each root, in root order; a missing root or folder gives none. */
  scan(roots: readonly LlmRoot[]): Promise<LlmFileEntry[]>;
  /** The first `n` bytes of a file (fewer when it is shorter): enough for the header facts. */
  headBytes(path: string, n: number): Promise<Uint8Array>;
  /** The file's sha256 as lowercase hex, streamed; rejects with an `AbortError` when `signal` aborts. */
  hash(path: string, signal?: AbortSignal): Promise<string>;
}

/** A file's sha256 with the size and modification time it was computed at: the hash is trusted while both still hold. */
export interface LlmHashRecord {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  /** Lowercase hex. */
  readonly sha256: string;
}

/**
 * Where the catalog keeps file hashes between runs (infra: `data/cache/llm.json`), by lower-cased absolute path, so a
 * multi-GB model is hashed once. Like `core/loras`' hash cache. A broken or missing file loads as `{}`; `save` replaces
 * the whole table.
 */
export interface LlmHashCache {
  load(): Promise<Readonly<Record<string, LlmHashRecord>>>;
  save(records: Readonly<Record<string, LlmHashRecord>>): Promise<void>;
}

/** Where a file on disk came from, keyed by its sha256 (SQLite `llm_origins`, migration `010-llm-origins.sql`). */
export interface LlmOrigin {
  readonly sha256: string;
  readonly repo: string;
  /** The 40-hex commit the file was downloaded at. */
  readonly revision: string;
  /** The path inside the repo. */
  readonly path: string;
  readonly role: 'model' | 'projector';
  /** The quant label (`Q6_K`); `''` for a projector. */
  readonly quant: string;
  /** For a model, the sha256 of the projector it was paired with at download time. */
  readonly pairSha256?: string;
}

/** The origins of the downloaded and the adopted files. Synchronous: SQLite through the studio's one connection. */
export interface LlmOriginStore {
  byHash(sha256: string): LlmOrigin | undefined;
  /** Stores an origin, replacing the one with the same sha256. */
  put(origin: LlmOrigin): void;
  all(): LlmOrigin[];
  /** Forgets the origin of the file with this sha256 (its file was deleted for good); no row is no error. */
  remove(sha256: string): void;
}
