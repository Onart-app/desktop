import type { Clock, IdGen, Timers } from '../../system/index.ts';
import type { PortProbe, ProcessInfo } from '../../processes/index.ts';
import type { LlmSettings, LlmSettingsSource } from '../../prompts/index.ts';
import type { LlmCatalog } from './llm-catalog.ts';
import type {
  GpuLease,
  GpuRelabel,
  LlmLauncher,
  LlmLoadCache,
  LlmLoadRecord,
  LlmLogReader,
  LlmProbe,
  LlmRecordStore,
} from './ports.ts';
import type {
  LlmInstalledList,
  LlmModelOverrides,
  LlmServerStatus,
  LlmSource,
  LlmTask,
  MemoryCause,
  MemoryPlacement,
} from '@onart/contracts';

/**
 * What the runtime reads from the studio's settings, asked afresh on every use so a change applies to the next call:
 * `llm.source`, `llm.local.active` and `llm.local.models`, plus the external server's own fields.
 */
export interface LlmRuntimeConfig {
  readonly source: LlmSource;
  /** The installed id of the active model; absent = none picked. */
  readonly active?: string | undefined;
  /** The user's own values per installed id. */
  readonly models: Readonly<Record<string, LlmModelOverrides>>;
  /** The external server: its address, model, key and temperature. Its `timeoutMs` also limits calls to the studio's own. */
  readonly external: LlmSettings;
}

/** The GPU's answer to a room check (`LlmRuntimeDeps.checkRoom`). */
export interface LlmRoomCheck {
  /** The VRAM asked for fits now. */
  readonly fits: boolean;
  /** The free VRAM read now, MB; `undefined` without a reading (no nvidia-smi). */
  readonly freeMb: number | undefined;
}

/** What `makeLlmRuntime` needs. */
export interface LlmRuntimeDeps {
  readonly catalog: LlmCatalog;
  readonly config: () => LlmRuntimeConfig;
  /** The scheduler's GPU lease (`Scheduler['withGpu']`): a user's change queues a `load` lease through it. */
  readonly lease: GpuLease;
  /** The scheduler's `relabelLease`: a change that lands while a `load` lease waits renames its queue row after the newest model. */
  readonly relabel: GpuRelabel;
  /**
   * The room check a GPU load makes at its turn, before it spawns: whether `needMb` fits now. It may move
   * our own engine parts to RAM to make the room (the memory service's rule); it never unloads anything out of memory.
   * `checkRoom(0)` reads the free VRAM for the delta of a load (`deltaMb`).
   */
  readonly checkRoom: (needMb: number) => Promise<LlmRoomCheck>;
  readonly ids: IdGen;
  readonly timers: Timers;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly launcher: LlmLauncher;
  readonly probe: LlmProbe;
  readonly records: LlmRecordStore;
  /** The load memory per model file (`data/cache/llm-loads.json`): what a start that reached `ready` measured. */
  readonly loads: LlmLoadCache;
  readonly logs: LlmLogReader;
  readonly info: ProcessInfo;
  /** Whether something accepts connections on a port of the range (`freePort`). */
  readonly portProbe: PortProbe;
  /** Absolute path of `llama-server.exe`, read at each start and status: the engines folder is live, a changed one is followed with no restart. */
  readonly exe: () => string;
  /** Whether that file exists (`no-engine` when not). */
  readonly exeExists: () => Promise<boolean>;
  /** Absolute path of `data/logs/llm.log`. */
  readonly logFile: string;
  /** The studio's empty folder for `--slot-save-path` (`data/run/llm-slots`): the slot of its server can then be erased. */
  readonly slotDir?: string | undefined;
  /** The user's extra start flags (`llm.flags`), read at every spawn: the words the installed llama-server takes. Absent: none. */
  readonly extraArgs?: (() => Promise<readonly string[]>) | undefined;
  /** The ports it may take, in order (9250–9254). */
  readonly ports: readonly number[];
  /** The server status changed: the studio publishes the `llm.server` event. */
  readonly onStatus: (status: LlmServerStatus) => void;
  /** Hears a failure that is no state of ours (a bug, a record that could not be written). */
  readonly onError?: (error: unknown) => void;
  /** Changes this close together are one load (default 500 ms). */
  readonly debounceMs?: number;
  /**
   * Whether the external server is there at all (a short look at its address; any answer counts, even a refusal, and so does a
   * look that merely ran out of time: a slow server is waking up). `false` only when nothing is listening (no connection): the
   * call is then refused at once, so the queue must not unload a frame model to make room for it; absent = the
   * server is taken to be there.
   */
  readonly externalReachable?: (() => Promise<boolean>) | undefined;
  /**
   * «Мовні моделі: Автоматично» (the memory switch `autoLoad.llm`, read live): a call that finds the server absent
   * starts it first, and a stale server is restarted before the call. Absent = manual. A parked helper comes back in both modes.
   */
  readonly autoLoad?: (() => boolean) | undefined;
  /**
   * The helper's chosen place, read live: `ram` starts it on the CPU inside a call, and `auto` falls back to the CPU when the card has
   * no room. Absent = the GPU, with its refusal.
   */
  readonly place?: (() => MemoryPlacement) | undefined;
}

/** What a memory load of the helper asks beyond the settings. */
export interface LlmLoadOptions {
  /**
   * The device: `true` runs the server on the CPU (placement `ram`), `false` on the GPU (placement `vram` or
   * `auto`). A server running on the other device is restarted. Absent: the last choice stays.
   */
  readonly cpu?: boolean;
  /**
   * The helper's restart («Спробувати знову», `llm.restart`, asked through the memory): forgets a sticky failure and starts the
   * server afresh, a healthy one too; its room is judged with the server it replaces ended.
   * @throws {AppError} `CONFLICT` with source `external` (the studio runs no server then).
   */
  readonly restart?: boolean;
}

/** The lease a call to the helper is made under: who and what it is, and the caller's abort signal. */
export type LlmCallLease = Pick<Parameters<GpuLease>[1], 'lease' | 'signal'>;

/** What a lease for a call to the helper needs: spread into `GpuLeaseOptions`. */
export interface LlmLeaseNeed {
  /** The VRAM the call needs; absent = the queue's default for an LLM task. */
  readonly needMb?: number;
  /** False for a call that holds no VRAM. */
  readonly cooldown?: false;
}

/** The studio's own llama-server, as the rest of the studio uses it. */
export interface LlmRuntime {
  /** The server's state now, from what is known (no I/O). */
  status(): LlmServerStatus;
  /** Looks again at the model and the engine file, then answers {@link LlmRuntime.status}. What `llm.server` calls. */
  refresh(): Promise<LlmServerStatus>;
  /** The installed models with their parameters, memory need and fit (`llm.installed`); drops the load memory of files gone. */
  installed(): Promise<LlmInstalledList>;
  /**
   * What the last start of the installed model `id` measured at `ready` (its load time, the VRAM it took), kept with its
   * file until the file goes; `undefined` for a model never loaded here or not installed.
   */
  lastLoad(id: string): Promise<LlmLoadRecord | undefined>;
  /**
   * At boot: ends a process a crashed studio left (by the record, after its facts check out) and the one the retired
   * script left. Starts nothing: launching Onart touches no GPU.
   */
  boot(): Promise<void>;
  /**
   * Tells the runtime the LLM settings changed, by `author` (default the user). A change that leaves the running
   * server on another model, device or context marks it `stale` («Перезавантажити»); another projector or other layers on the card
   * restart it at once through the GPU lane, like a place move (the server was loaded already). A server that is not running only
   * has the change stored, and sampling changes queue nothing. Changes 500 ms apart are one look.
   */
  applySettings(author?: LlmTask['author']): void;
  /**
   * Loads the model the settings name: queues one `load` lease, which makes room first and then starts the
   * server. Resolves when the server is ready, rejects with the refusal (`GPU_BUSY` no room, `LLM_UNAVAILABLE`, or
   * `CANCELLED` by {@link LlmRuntime.cancelLoad}).
   */
  load(author?: LlmTask['author'], options?: LlmLoadOptions): Promise<void>;
  /**
   * Stops the server (its process ends, the state reads `stopping` until it is gone). Cancels a load that is
   * queued or starting first.
   * @throws {AppError} `CONFLICT` with `details.reason` `in-use` while a call to the helper is in its turn (from its first step: the check, the
   *   start of the server, the run), so a delete of the model's file is refused `busy` instead of racing the call.
   */
  unload(): Promise<void>;
  /**
   * Parks the server: stops it to give its VRAM to a frame and remembers that, so the next call starts it
   * again by itself, in both modes. Refuses while a call is in its turn. Ends with a load, an explicit {@link LlmRuntime.unload}, a
   * crash, a restart ({@link LlmLoadOptions.restart}) and {@link LlmRuntime.stop}.
   * @throws {AppError} `CONFLICT` with `details.reason` `in-use` while a call to the helper is in its turn.
   */
  park(): Promise<void>;
  /**
   * The helper's start flags changed (`llm.flags`): a server that runs is ended on the GPU lane once no call holds it and is parked,
   * so the next call starts it with the new flags; one that does not run is left as it is. Resolves when the lane's turn is over.
   * @throws {AppError} `CANCELLED` when the studio stops first.
   */
  applyFlags(): Promise<void>;
  /**
   * Runs `work` in a turn of the GPU lane with the studio's server ended (no call holds it; none can start it until `work` is over),
   * named `label` in the queue: what a switch of the engine's folders needs. The server stays off afterwards: only a load or a call
   * under «Автоматично» starts it. `signal` takes the turn off while it waits.
   * @throws {AppError} `CANCELLED` when `signal` aborts first or the studio stops; what `work` throws.
   */
  withServerStopped<T>(label: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Whether the helper is parked now. */
  parked(): boolean;
  /**
   * The studio act that started the server without going through the memory (a call's own load lease: cause `auto`, `by` the
   * caller), until the server stops; `undefined` otherwise. The memory names the change with it.
   */
  cause(): MemoryCause | undefined;
  /** The free VRAM (MB) before the spawn of the start under way on the GPU; `undefined` outside such a start (the memory's live reading of the helper). */
  startFreeMb(): number | undefined;
  /**
   * Cancels the load that is queued or starting: a starting server's process is ended by its recorded
   * facts and the state becomes `stopped`. False when no load is pending.
   */
  cancelLoad(): boolean;
  /**
   * The check every call to the helper makes when its turn on the GPU lane starts: a running server answers
   * (the call goes to the model that runs, even when the settings name another); nothing is started here. Nothing to do for
   * an external server.
   * @throws {AppError} `LLM_UNAVAILABLE` with `details.reason` `not-loaded` when the studio's server is not running (no load
   * is queued for the call), `no-model`, `no-engine` or `failed` (a failed start rejects every call behind it).
   */
  requireReady(): Promise<void>;
  /**
   * Runs one call to the helper: {@link LlmRuntime.requireReady}, then `call`. A 5xx or a dropped connection from the
   * studio's own server counts as a crash: the process is ended, and nothing starts it again by itself.
   */
  call<T>(signal: AbortSignal | undefined, call: () => Promise<T>): Promise<T>;
  /**
   * Runs `work` as a call to the helper under a GPU lease: the same as `withGpu` with {@link LlmRuntime.call},
   * except that inside the lease, which holds the lane, the server is started first when it is parked (both modes), or absent /
   * stale while «Мовні моделі» is «Автоматично» (cause `auto`, `by` the author). The start makes its room through `checkRoom`;
   * its refusal is the call's error.
   */
  leasedCall<T>(options: LlmCallLease, work: (signal: AbortSignal) => Promise<T>): Promise<T>;
  /** The settings the prompt use cases read on every call: the studio's server (port, alias, sampling) or the external one. */
  readonly clientSource: LlmSettingsSource;
  /**
   * What `leased()` passes to the GPU lease of a call: no VRAM for a call to the studio's server, which is
   * never loaded by a call; nothing for an external server that answers (the queue's default), and no VRAM for one that
   * does not.
   */
  needMb(): Promise<LlmLeaseNeed>;
  /** Ends the process (verified) and drops the pending change; the studio's shutdown calls it beside the engines'. */
  stop(): Promise<void>;
  /** Resolves when no `load` lease is pending; for tests. */
  settled(): Promise<void>;
}
