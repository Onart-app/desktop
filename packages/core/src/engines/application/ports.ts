import type { ProcessFacts } from '../../processes/index.ts';
import type {
  DoorRefusalReason,
  EngineJob,
  EngineKind,
  EnginePostJob,
  EngineStatus,
  JobId,
  LoadType,
  MemoryPartKey,
  MemoryRole,
  SkipResult,
} from '@onart/contracts';

/** The first stdout line of the engine's launcher, `engines/comfy/launch.py`. */
export interface EngineLaunch {
  /** The real interpreter (the venv `python.exe` is only a launcher). */
  readonly pid: number;
  /** The interpreter's parent: the venv launcher. */
  readonly ppid: number;
  readonly port: number;
  /** ComfyUI's version, from its `comfyui_version.py`. */
  readonly comfyui: string;
  readonly python: string;
}

/** A running engine process tree started by us. */
export interface EngineProcessHandle {
  /** The process we spawned: the venv launcher. */
  readonly launcherPid: number;
  readonly launch: EngineLaunch;
  /** Settles with the exit code (null when a signal or a kill ended it). */
  readonly exited: Promise<number | null>;
  /**
   * Closes the engine's stdin: `launch.py`'s watchdog then exits with 15. Nothing is ever
   * written to that stdin (the Windows pipe gotcha).
   */
  closeStdin(): void;
  /** The last line the engine printed to its error stream: why ComfyUI's own argument parser or import stopped it after the launch line. */
  lastOutput?(): string;
}

/** How a start attempt ended: launched, or exited before it reported its PID. */
export type EngineStartResult =
  | { readonly kind: 'launched'; readonly handle: EngineProcessHandle }
  | { readonly kind: 'exited'; readonly code: number | null; readonly reason: string };

/** Starts the engine launcher on a port (infra: the venv python with `launch.py`). */
export interface EngineProcess {
  /** Resolves once `launch.py` printed its launch line, or once it exited before that. */
  start(port: number): Promise<EngineStartResult>;
}

/** Asks the engine whether it serves requests (ComfyUI: `GET /system_stats`). */
export interface EngineProbe {
  ready(port: number): Promise<boolean>;
}

/** One device the engine sees (ComfyUI's `devices[]` of `GET /system_stats`), its memory in MiB. */
export interface EngineDevice {
  readonly name: string;
  /** `cuda` (NVIDIA and ROCm), `xpu`, or `cpu` (never a diffusion path). */
  readonly type: string;
  readonly index: number;
  readonly totalMb: number;
  readonly freeMb: number;
}

/** Asks the running engine which devices it sees, the primary one first. */
export interface EngineDevices {
  /** The engine's devices on `port`; empty when it does not answer. */
  read(port: number): Promise<readonly EngineDevice[]>;
}

/** `data/run/engine.json`: the engine this studio started, by the facts that identify it. */
export interface EngineRecord {
  readonly port: number;
  readonly launcher: ProcessFacts;
  readonly interpreter: ProcessFacts;
  /** UTC ISO-8601 with milliseconds. */
  readonly recordedAt: string;
}

/** Reads and writes the engine record. `clear` leaves an empty record, it deletes nothing. */
export interface EngineRecordStore {
  read(): Promise<EngineRecord | undefined>;
  write(record: EngineRecord): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Where a running job stands. `queued`: the engine accepted it; `loading`: a model loader
 * node runs; `running`: any other node, with sampler or tile steps when it reports them.
 */
export interface EngineProgress {
  readonly phase: 'queued' | 'loading' | 'running';
  /** The graph node that runs, e.g. `"3"`. */
  readonly node?: string;
  /** Its class, e.g. `KSampler`, `UNETLoader`. */
  readonly nodeType?: string;
  readonly step?: number;
  readonly steps?: number;
  /**
   * A remote engine's id for the call: its own before a paid request is sent (the call may be charged from then on, so a restart still
   * finds it), the provider's once it answers. The job's record keeps the last one.
   */
  readonly requestId?: string;
  /** A remote engine's word that the provider refused the call (an error answer, or nothing was sent): nothing was charged, so the call is not counted. */
  readonly notCharged?: true;
  /**
   * A remote engine that quotes each call reports the quote in dollars here, once it passed the limit and before the paid request is
   * sent: core holds it among the running calls until the call ends. A report with a quote is for the spend record alone.
   */
  readonly quote?: number;
  /** The job's graph carries the node that lets its sampler stop at a step boundary, and the sampler can stop (`Engine.skip`). */
  readonly skippable?: boolean;
}

/**
 * A live preview of the step in progress: a small decoded picture the engine
 * hands over while it samples. Never stored; core holds only the latest one per job.
 */
export interface EnginePreview {
  /** `image/jpeg` or `image/png`. */
  readonly mime: string;
  readonly bytes: Uint8Array;
}

/** A file a job produced, still in the engine's own folders (2.7 moves it into the project). */
export interface EngineOutputFile {
  /** The graph node that wrote it. */
  readonly node: string;
  /** Windows absolute path. */
  readonly path: string;
  /** `output` for saved files, `temp` for previews. */
  readonly folder: 'output' | 'temp';
}

/** What a finished job produced. */
export interface EngineResult {
  readonly outputs: EngineOutputFile[];
  /**
   * The picture of a `session` job, in memory: the engine took it from its own memory and wrote nothing to its
   * folders, so `outputs` is empty. Absent for a normal job, and for a session job that produced none.
   */
  readonly picture?: Uint8Array;
  /** Nodes the engine took from its cache instead of running them. */
  readonly cachedNodes: string[];
  readonly durationMs: number;
  /**
   * The steps the sampler ran and the steps its pass had (fewer than requested on an img2img or a `denoise` pass) when the rest
   * were skipped (`Engine.skip`); absent when every step ran.
   */
  readonly skipped?: SkipResult;
  /**
   * What a remote engine knows of the call that the request does not: the seed the provider drew with (it is the frame's seed)
   * and the id it gave the call, and what the provider settled the call at (`cost`, in the spend currency) when it answers one. Absent for
   * a local engine.
   */
  readonly used?: {
    readonly seed?: number;
    readonly requestId?: string;
    readonly cost?: number;
  };
}

/**
 * A model runtime behind the studio: ComfyUI or the stub. Every failure is an `AppError`: `ENGINE_UNAVAILABLE` when it cannot run at
 * all, `ENGINE_FAILED` with `details.kind` (oom | cuda | other) when a job failed,
 * `CANCELLED` when the signal aborted it.
 */
export interface Engine {
  readonly kind: EngineKind;
  ensureRunning(): Promise<void>;
  /**
   * Runs one generation job. `onPreview`, when given, hears a preview of the step in progress: only for this job, often several a second, and none once it has ended.
   * Post-processing has none.
   */
  run(
    job: EngineJob,
    signal: AbortSignal,
    onProgress: (progress: EngineProgress) => void,
    onPreview?: (preview: EnginePreview) => void,
  ): Promise<EngineResult>;
  /**
   * Runs a post-processing procedure on one staged image:
   * the engine builds its own graph or pipeline for `job.kind` and writes one PNG of
   * `job.target`'s size. Same progress, result and errors as `run`.
   */
  postProcess(
    job: EnginePostJob,
    signal: AbortSignal,
    onProgress: (progress: EngineProgress) => void,
  ): Promise<EngineResult>;
  /**
   * Ends the running job's sampling at the end of the step in flight; its graph goes on through the VAE and the save, so the
   * run resolves with a result whose `stepsDone` is the answer's. The job's abort is never touched. Optional: an engine that
   * cannot stop a sampler has none.
   * @throws {AppError} `CONFLICT` with a `SKIP_REFUSAL` reason: not running in the engine, no sampler pass active, no step
   * done yet, or the step in flight is the last. A second call for the same job answers the same result.
   */
  skip?(jobId: JobId): Promise<SkipResult>;
  /** Unloads the models and frees memory; the process keeps running. */
  free(): Promise<void>;
  stop(): Promise<void>;
  /**
   * The engine's status as the studio already knows it (its supervisor's state), without asking the engine: it never waits.
   * A stop reads it to find the engines that are up, so a hung engine does not hold the stop.
   */
  state(): EngineStatus;
  /**
   * The model parts a job's graph loads, keyed the way the held graph keys them, so «what a model
   * needs» and «what a job asks for» agree; a post-process job names its upscaler or cut-out part. Optional: an engine
   * without held parts has none to name.
   */
  parts?(job: EngineJob | EnginePostJob): readonly EnginePart[];
  /**
   * The files the engine's own loaders of a job's graph read inside the job: a loader that takes a link at its load
   * (a «diff» ControlNet, a hypernetwork) cannot be held ahead, so the engine reads its file when the job runs. A LoRA is
   * left out (it patches a clone of the held model and the panel shows it). Optional: an engine without such loaders has none.
   */
  ownFiles?(job: EngineJob): readonly string[];
  /**
   * Loads the parts into VRAM or RAM and holds them (`OnartLoad`); a part already held is moved to VRAM
   * when `vram` is asked («Завантажити» of a part in RAM), else left as it is. Stops
   * at `signal` between parts. `limitMs` is how long a part's read may stay silent before it fails (absent: the engine's own
   * limit for a hold); a big part on a slow disk is given more than a small one.
   */
  hold?(
    parts: readonly EnginePart[],
    place: EnginePlace,
    signal: AbortSignal,
    limitMs?: number,
  ): Promise<void>;
  /** Moves held parts out of VRAM into RAM; they stay held (`OnartOffload`). */
  offload?(keys: readonly MemoryPartKey[]): Promise<void>;
  /** Drops held parts out of memory altogether (`OnartRelease` and the cache reset). */
  release?(keys: readonly MemoryPartKey[]): Promise<void>;
  /** What the engine holds and measures now. */
  memory?(): Promise<EngineMemory>;
  /**
   * Removes what one ended job left in the engine (a job of the anonymous session): its runs' entries in the
   * engine's history, the files its runs wrote that are still in the engine's own folders (the frame already took its PNG),
   * and the staged inputs named in `trace.inputs`. Optional: an engine that keeps nothing has nothing to forget. A file
   * already gone is no failure; any other failure rejects (the caller logs it, the job's outcome stands).
   */
  forget?(trace: EngineTrace): Promise<void>;
  /**
   * Drops everything the engine keeps in memory for the anonymous session: every untaken picture and every stashed
   * input, whatever job they belong to. The session's end calls it after its jobs' own forgets, so a forget that failed leaves no
   * plaintext in the engine. Optional: an engine that keeps nothing in memory has nothing to drop. An engine that is not running
   * kept nothing (resolves); any other failure rejects.
   */
  forgetAll?(): Promise<void>;
}

/** What {@link Engine.forget} removes for one job. */
export interface EngineTrace {
  readonly jobId: JobId;
  /**
   * The staged input names (`<sha256>.<ext>`) to remove: the job's own, less any another live job still stages, so a
   * queued job never loses its input.
   */
  readonly inputs: readonly string[];
}

/** Where the engine loads a part: VRAM (computes) or RAM (rests; a job streams it in). */
export type EnginePlace = 'vram' | 'ram';

/**
 * One model part a job's graph loads, as the engine names it: the key its held loader is looked up by,
 * the role, the loader's class and the file (for the tooltip).
 */
export interface EnginePart {
  readonly key: MemoryPartKey;
  readonly role: MemoryRole;
  readonly class: string;
  readonly file?: string;
  /**
   * The «Автоматично» switch the part follows, set where a job's parts are built (a procedure's parts follow the helper
   * switch, whatever their loader's role); absent, its role's type. Read it through `partLoadType`.
   */
  readonly loadType?: LoadType;
}

/**
 * What the engine says of the latents a held diffusion model makes (its `latent_format`): `decoder` is the name of the small preview
 * decoder it asks for (`taesdxl_decoder`), `null` when the model has none; `rgb` says the format has linear factors for the plain
 * preview; `factor` is the pixels one latent cell covers.
 */
export interface EngineLatent {
  readonly decoder: string | null;
  readonly rgb: boolean;
  readonly factor: number;
}

/** A part the engine holds (`_held`), with what it measures: `GET /onart/memory`'s `held`. */
export interface EngineHeldPart {
  readonly key: MemoryPartKey;
  readonly class: string;
  readonly sizeBytes: number;
  readonly vramBytes: number;
  /** The part has no patcher the engine's memory could move: it rests in RAM (a style model, a T2I adapter, the cut-out remover). */
  readonly rests?: boolean | undefined;
  /** The latent format of a held diffusion model, as the engine reports it; absent for every other part. */
  readonly latent?: EngineLatent | undefined;
}

/**
 * A patcher the engine loaded outside our holds: a re-read the held graph missed. Infra reports it; the
 * part's cause becomes `job`.
 */
export interface EngineUntrackedPart {
  readonly class: string;
  readonly file: string;
  readonly sizeBytes: number;
  readonly vramBytes: number;
}

/**
 * The load the engine has under way: the part's key, whether the loader is still reading the file (`disk`) or the weights are
 * moving to the card (`vram`), and the bytes of the part on the card so far against its size (0 while it is not built).
 */
export interface EngineLoading {
  readonly key: MemoryPartKey;
  readonly phase: 'disk' | 'vram';
  readonly doneBytes: number;
  readonly sizeBytes: number;
}

/** What the engine holds and measures now: `GET /onart/memory`, read at a fixed cadence by infra. */
export interface EngineMemory {
  readonly held: readonly EngineHeldPart[];
  readonly untracked: readonly EngineUntrackedPart[];
  readonly reservedBytes: number;
  readonly allocatedBytes: number;
  /** The load under way, absent when none is. */
  readonly loading?: EngineLoading | undefined;
}

/** An engine the studio can run jobs on, with what identifies its build in a frame's key. */
export interface EngineEntry {
  readonly engine: Engine;
  /** Shown in a sidecar's `engineVersion`, e.g. `ComfyUI v0.40.0`. */
  readonly version: string;
  /** The extra start flags the engine runs with now (`engine.flags`), for a sidecar: none when it runs on its own alone. */
  readonly flags?: () => readonly string[];
  /** Joins the adapter version: the torch build's key lock (`lock.26236627`), which changes only when the pinned build changes, not with an engine update. */
  readonly lock: string;
  /**
   * The engine runs on the GPU: the scheduler applies the VRAM gate and the idle unload to it.
   * False for the stub, which needs neither.
   */
  readonly usesGpu: boolean;
  /**
   * Set while the engine is taken out of use (an install or sync is rewriting it, or it is not installed and a stand-in holds
   * its place): the words. A generating door refuses for it at once, so no job is keyed with the stand-in's `lock`.
   */
  readonly suspended?: string | undefined;
  /**
   * Why `suspended` is set: `engine-missing` for a stand-in, `engine-installing` (the default) for an install or sync,
   * `provider-key-missing` for a remote engine whose provider has no key stored.
   */
  readonly suspendedReason?:
    | Extract<DoorRefusalReason, 'engine-missing' | 'engine-installing' | 'provider-key-missing'>
    | undefined;
}

/** The engines of this studio by kind; the composition root builds it once. */
export interface EngineRegistry {
  get(kind: EngineKind): EngineEntry | undefined;
  /** Every engine, for stopping them all on shutdown. */
  all(): readonly EngineEntry[];
}
