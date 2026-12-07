import type { Engine } from '../../engines/index.ts';
import type { ProcessReading } from '../domain/ram-share.ts';
import type {
  LLM_SERVER_STATES,
  LlmStartFailure,
  LoadType,
  MemoryCause,
  MemoryPartKey,
  MemoryPlacement,
} from '@onart/contracts';

export type { Clock, GpuProbe, MemoryProbe, Timers } from '../../system/index.ts';
export type { EventBus } from '../../events/index.ts';
export type { OwnRoot, ProcessReading, ProcessSample } from '../domain/ram-share.ts';

/**
 * The engine's memory calls the service drives (the engine port's optional members, required here): what it
 * holds and measures, and the three acts on held parts. An engine that lacks them holds nothing.
 */
export type MemoryEngine = Pick<Required<Engine>, 'hold' | 'offload' | 'release' | 'memory'>;

/**
 * One model part the engine holds: the key, the role, the loader's class and the file (the engine port's `EnginePart`,
 * taken from the port's `hold` so it is not declared twice).
 */
export type EnginePart = Parameters<MemoryEngine['hold']>[0][number];

/** A state word of the studio's LLM server (`LLM_SERVER_STATES`). */
export type LlmServerState = (typeof LLM_SERVER_STATES)[number];

/**
 * The LLM as the memory sees it: its server state, its VRAM delta measured at ready (`null` when none, as for a CPU
 * model), whether it is stale after a settings change, and whether the server is outside the studio (`external`: not ours
 * to load). `cause` is the studio's act that made the last change, when the runtime recorded one.
 */
export interface LlmReading {
  /** The model the runtime names, or `null` when it names none (a stopped server): the part then keeps the chosen model's name. */
  readonly name: string | null;
  readonly state: LlmServerState;
  readonly external: boolean;
  readonly vramMb: number | null;
  /**
   * The free VRAM (MB) before the spawn of the start under way on the GPU: the probe reads the helper's growing VRAM from it
   * while it starts (free before less free now). Absent outside such a start.
   */
  readonly freeBeforeMb?: number;
  readonly stale: boolean;
  /** Stopped by the studio to give its VRAM to a frame; the next call starts it again by itself. */
  readonly parked: boolean;
  /** Why the last start failed, read from the server's own log (`failed` only); `undefined` when the log gave none. */
  readonly reason?: LlmStartFailure;
  readonly cause?: MemoryCause;
}

/**
 * The studio's LLM server (`llm-runtime`, wired by `apps/server`): read by the probe, loaded and unloaded by
 * the service's lane. The runtime's own room check is the service's (`decideRoom`), so `load` does not judge the room.
 */
export interface LlmResidency {
  /** The LLM now, or `null` when no model is chosen. */
  read(): LlmReading | null;
  /**
   * Starts the chosen model; resolves at `ready`. Aborts with the signal, ending our recorded process. `cpu` runs it on the
   * CPU (`--device none -ngl 0`, placement `ram`); absent, the last placement stays (the GPU at first). A server running on another device
   * is restarted. `restart` starts it afresh whatever its state (a failure is forgotten, a healthy server ends
   * first): «Спробувати знову» / `llm.restart`.
   */
  load(
    signal: AbortSignal,
    options?: {
      readonly cpu?: boolean;
      readonly restart?: boolean;
      /** Whose task the start is on the queue: the agent that asked, else the user. */
      readonly author?: 'user' | 'agent';
    },
  ): Promise<void>;
  /** Stops the server; resolves when the process is gone. Ends `parked`. */
  unload(): Promise<void>;
  /** Stops our server to give its VRAM away and keeps it `parked`: the next call starts it again. */
  park(): Promise<void>;
}

/**
 * The PC's process table with the studio's roots (infra: a long-lived reader on Windows). `read` never waits: it answers the
 * last reading, `null` until there is one (the first ask, a PC the reader does not support, a reader that failed).
 */
export interface ProcessMemory {
  read(): ProcessReading | null;
}

/** The «Автоматично завантажувати» switches and the idle minutes, read live. */
export interface MemoryConfig {
  /** The three switches: diffusion, the LLM, and the other parts (`aux`). */
  autoLoad(): { readonly diffusion: boolean; readonly aux: boolean; readonly llm: boolean };
  /**
   * Where a part is chosen to load, whatever its group's switch says: its own stored place, else its group's (`auto`, `vram` or
   * `ram`); the group is the part's `loadType`, never its key's role. Whether the part computes on the CPU is not judged here (the table does).
   */
  where(key: MemoryPartKey, loadType: LoadType): MemoryPlacement;
  /** The idle minutes of the two steps; `null` is «Ніколи». */
  idleMinutes(): { readonly toRam: number | null; readonly out: number | null };
  /** The studio's ceilings: the RAM and the VRAM it counts as its whole memory, in MB; `null` is all the PC has. */
  caps(): { readonly ramMb: number | null; readonly vramMb: number | null };
  /** Calls `listener` when a setting changed; the returned function stops it. */
  onChange(listener: () => void): () => void;
}

/**
 * What an act at the GPU lane's turn gives back: `answer` at once, and `settled` when the act is done with the engine. The
 * turn lasts until then, so no job starts while the engine still moves a part.
 */
export interface TurnAct<T> {
  readonly answer: T;
  readonly settled: Promise<void>;
}

/**
 * A turn on the GPU lane: every act that reaches the engine from the memory lane — a load or an
 * unload the user or an agent asked for, an idle step, the restore after a job — takes one, so the engine never meets it
 * beside a job. The turn comes after the running job and before the queued ones. An act made inside a lane item (a job's
 * automatic load, an OOM recovery) takes no second turn, and the helper's start asks its room inside its own lease.
 * `apps/server` wires it to `Scheduler.act`.
 */
export interface GpuTurn {
  /** True while a job, a helper call or another act holds the lane: an act asked for now waits for its turn. */
  readonly held: () => boolean;
  /**
   * Runs `act` at the lane's turn: it judges and queues its items and gives the answer; the turn lasts until `settled`.
   * Resolves with the answer. `options.signal` takes the act off while it waits.
   * @throws {AppError} `CANCELLED` when the signal aborts first or the studio stops; what `act` throws.
   */
  readonly run: <T>(
    act: (signal: AbortSignal) => Promise<TurnAct<T>>,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<T>;
}

/** The parts the waiting and running jobs need: an idle part never leaves memory while one of them needs it. */
export interface PartDemand {
  /** The keys of the parts running, queued and waiting jobs need now. */
  needed(): ReadonlySet<MemoryPartKey>;
  /** How many jobs wait for a part that is not held (the alert row's «N кадрів чекають»). */
  waiting(): number;
  /** Calls `listener` when the demand changed; the returned function stops it. */
  onChange(listener: () => void): () => void;
}
