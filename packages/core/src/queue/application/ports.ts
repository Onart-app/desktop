import type {
  Author,
  CardId,
  ErrorPayload,
  Job,
  JobId,
  JobState,
  MemoryCause,
  MemoryPartKey,
  MemoryPlacement,
  PostProcessWork,
  ProjectId,
  ResolvedJob,
  ThreadId,
  TurnId,
} from '@onart/contracts';
import type { EnginePart, RoomSnapshot } from '../../memory/index.ts';

/** A job with what the executor needs to run it later: its resolved parameters and key. */
export interface JobRecord {
  readonly job: Job;
  /**
   * Every parameter settled: the input of the adapter's `buildJob`. For a post-processing job
   * (`postprocess` set) these are the parameters its child frame records: the source's, with
   * the output size, the procedure as `mode` and the source as `parentId`.
   */
  readonly resolved: ResolvedJob;
  /** Set for a post-processing job (`onart pp`): the procedure and its source image. */
  readonly postprocess?: PostProcessWork;
  /** The frame key, computed at submit. */
  readonly key: string;
  /** Warnings of resolution, carried into the frame's sidecar. */
  readonly warnings: readonly string[];
}

/** Filters of `jobs.list`; the newest job comes first. */
export interface JobFilter {
  /** Only the jobs of this project (a project's deletion asks whether any is queued or running). */
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly turnId?: TurnId | undefined;
  /** Only the jobs of normal workspaces' projects: what an agent and the normal side of the user's window see (the session is a sealed side). */
  readonly normalOnly?: boolean | undefined;
  /** Only the jobs of the anonymous session's projects: what the session side of the user's window sees. */
  readonly anonymousOnly?: boolean | undefined;
  /** Only the jobs this author started (`user`, or one `agent:<name>`): the default model is the user's latest job's. */
  readonly author?: Author | undefined;
  /** `generate`: only generation jobs, no post-process (a cutout of an imported photo is no model choice of the user's). */
  readonly kind?: 'generate' | undefined;
  readonly states?: readonly JobState[] | undefined;
  readonly limit?: number | undefined;
}

/** Where jobs are kept (infra: SQLite). Synchronous: one writer. */
export interface JobRepository {
  /** @throws {AppError} `CONFLICT` when the id is taken. */
  insert(record: JobRecord): void;
  /** Saves the mutable fields of a job (state, attempts, progress, error, frame, times). */
  update(job: Job): void;
  /**
   * Files a queued job of a request that grew into the card the request founded: its resolved parameters take `cardId` and `batch`,
   * so its frame lands in that card. Only a job still `queued` changes (a job that has started saves into the card it began with);
   * any other row is left as it is.
   */
  joinCard(id: JobId, cardId: CardId): void;
  findById(id: JobId): Job | undefined;
  findRecord(id: JobId): JobRecord | undefined;
  list(filter: JobFilter): Job[];
}

/**
 * How `RunJob` left a job. `finished`: it is `done`, `cancelled` or was not runnable any
 * more, and the row says so. `failed`: it stopped on `error` and the row still shows the step
 * it reached, so the scheduler decides between a retry and `failed`. `paused`: the engine stopped
 * because a pause aborted the signal (`PAUSED`); the row still shows the step it reached and the
 * scheduler puts the job back in the queue.
 */
export type JobOutcome =
  | { readonly kind: 'finished' }
  | { readonly kind: 'paused' }
  | { readonly kind: 'failed'; readonly error: ErrorPayload };

/** Runs one job through its engine, recording the states from `starting` on (generation's `makeRunJob`). */
export type RunJob = (id: JobId, signal: AbortSignal) => Promise<JobOutcome>;

/**
 * The model memory as the GPU lane reads and acts on it: which parts are held (in VRAM or RAM), which
 * are on their way, the room a job's gate judges, and the acts a lane item makes. `apps/server` wires it over `core/memory`
 * (S10); the queue never reads an engine itself. Acts answer when they are done: a refused load rejects with `NO_ROOM`
 * and the room, a failed one with the engine's error.
 */
export interface PartMemory {
  /** The keys of the parts held now, in VRAM or RAM. */
  held(): ReadonlySet<MemoryPartKey>;
  /** The keys of the parts a load is queued or running for. */
  loading(): ReadonlySet<MemoryPartKey>;
  /**
   * Whether the memory has a row for the part. A job that names a part with none can never be loaded, by any switch or act: the
   * lane fails it at once instead of letting it wait (`unknown-part`).
   */
  knows(key: MemoryPartKey): boolean;
  /**
   * Calls `listener` when what is held or loading changed; the returned function stops it. `cause` is the cause of the
   * change that fired it (`engine-exit` when an engine process is gone), so the queue hears every exit, its own or not.
   */
  onChange(listener: (cause?: MemoryCause) => void): () => void;
  /** A fresh reading of the room; `inUse` are the parts the judged job uses, which are not reclaimable. */
  room(inUse: readonly MemoryPartKey[]): Promise<RoomSnapshot>;
  /**
   * Loads `keys` to the placement `to` and resolves once each is held; with no `to` each part takes the place chosen for it (`auto`:
   * the studio places it).
   * @throws {AppError} `GPU_BUSY` with `details.reason` `no-room` (the room said no), or the engine's error.
   */
  load(
    keys: readonly MemoryPartKey[],
    to: MemoryPlacement | undefined,
    cause: MemoryCause,
    signal: AbortSignal,
  ): Promise<void>;
  /**
   * A job's switch of model: the held parts that served only the setup before the job's `parts` leave memory (cause
   * `switch`, `by` its model) and this resolves once they are out. Called inside the job's own lane item, before its load or
   * its run; a part any job uses or needs, or the lane moves, stays. Never rejects for a release that failed: the part reads
   * `failed` and the job goes on.
   */
  switchTo(parts: readonly EnginePart[], by: string, signal: AbortSignal): Promise<void>;
  /**
   * Parks the helper: its server is stopped to give the VRAM to a frame and comes back with the next call.
   * Only an LLM placed `auto` that no call uses is parked; resolves when it is gone. False when it was not parked.
   */
  parkLlm(cause: MemoryCause): Promise<boolean>;
  /** OOM recovery: every held engine part moves VRAM → RAM, whatever uses it; they stay held. */
  offloadAll(cause: MemoryCause): Promise<void>;
  /**
   * A pause's take-off (`Scheduler.pause`): the loads that have not begun, and the acts still waiting for the GPU lane's turn, leave.
   * The user's and the agents' acts are held (their parts read `waiting`) and come back on `giveLoadsBack`; the others leave with the
   * cause `pause`, and a job's automatic load whose parts were taken off rejects `CANCELLED` with `details.reason` `paused`. The
   * helper's start is killed. A part the engine is reading finishes and stays held.
   */
  takeLoadsOff(): void;
  /**
   * `Scheduler.resume` of a pause: the loads `takeLoadsOff` held are asked again, each as an act waiting for the GPU lane's turn, so
   * they queue before the lane picks a job. Never awaits: each act is judged at its turn.
   */
  giveLoadsBack(): void;
  /** An engine process is gone (`cuda`, `crash`, `stop`): its parts leave memory with that cause. */
  engineStopped(by: 'cuda' | 'crash' | 'stop'): void;
}
