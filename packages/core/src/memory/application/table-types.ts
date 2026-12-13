import type { RoomSnapshot } from '../domain/room.ts';
import type { Residency } from '../domain/residency.ts';
import type {
  EnvironmentStatus,
  LoadType,
  MemoryCause,
  MemoryPart,
  MemoryPartKey,
  MemoryPlace,
  MemoryPlacement,
  MemoryRole,
  ModelId,
  ModelMemory,
  ResidencyState,
  Room,
} from '@onart/contracts';
import type { Clock, EnginePart, EventBus, MemoryConfig, PartDemand } from './ports.ts';
import type { EngineReading, Reading } from './probe.ts';

// The types and constants of the table of parts (`part-table.ts`) and of the status it builds (`table-status.ts`).

/** The transitions the ring keeps (the last 20 changes, in memory only). */
export const RING_SIZE = 20;
/** The transitions a part's tooltip shows (its last 3). */
export const PART_RING_SIZE = 3;

/** The states a loaded part comes from when it starts (its idle clock starts then, not at an offload). */
export const LOAD_ENTRY_STATES: readonly ResidencyState[] = [
  'loading',
  'waiting',
  'absent',
  'failed',
];

const MIB = 1024 * 1024;
export const MINUTE_MS = 60_000;

/** Converts bytes to whole MiB. */
export const mibOf = (bytes: number): number => Math.round(bytes / MIB);

/** One entry of the transitions ring (`memory.status`'s `transitions`). */
export type Transition = ModelMemory['transitions'][number];

/** One part as the service tracks it: its descriptor, residency, measured figures, use and its last refusal. */
export interface Tracked {
  readonly key: MemoryPartKey;
  readonly role: MemoryRole;
  spec: EnginePart;
  name: string;
  file: string | undefined;
  models: ModelId[];
  device: 'gpu' | 'cpu';
  /** The engine reported this part without a patcher to move (`rests`): its one place is RAM, so its device stays `cpu` for the server's life. */
  rests: boolean;
  /** A text encoder whose variant in use is marked to load on the CPU (the manifest's `cpu`). */
  cpuAllowed: boolean;
  /** With `cpuAllowed`: its key while the video card computes it, under which its fixed place is kept. */
  gpuKey: MemoryPartKey | undefined;
  /** A helper's companion file (a file its row needs beside its primary one): the key of the helper's primary part, whose row it counts in. */
  partOf: MemoryPartKey | undefined;
  chosen: boolean;
  /** Which «Автоматично» switch governs the part: set where the part is built (its role's, or a procedure's own), read by every reader of the switch. */
  loadType: LoadType;
  auto: boolean;
  stale: boolean;
  sizeMb: number | null;
  sizeFrom: 'memory' | 'file' | 'estimate';
  vramMb: number | null;
  ramMb: number | null;
  /** Where the part is meant to sit: set by a load or a move, `null` while the part is not held and not parked. */
  placement: MemoryPlacement | null;
  /** The LLM stopped by the studio to give its VRAM away; the next call starts it again. */
  parked: boolean;
  res: Residency;
  use: MemoryPart['use'];
  room: Room | undefined;
  loadTo: 'vram' | 'ram' | undefined;
  lastUseMs: number;
  loadingSinceMs: number | undefined;
}

/** The clock, the events, the settings and the demand the table reads and writes. */
export interface PartTableDeps {
  readonly clock: Clock;
  readonly events: EventBus;
  readonly config: MemoryConfig;
  readonly demand: PartDemand;
  /**
   * The name the studio gave a part it described before (a helper model by its catalog name): the name of a part the engine holds that no
   * choice names now. Absent, or `undefined` for a key it never described: the loader's class stands.
   */
  readonly nameOf?: ((key: MemoryPartKey) => string | undefined) | undefined;
}

/** What the table asks of the lane and the idle timer when a residency changes. */
export interface PartTableHooks {
  laneStatus(): ModelMemory['lane'];
  armIdle(): void;
}

/** One residency change: the part's new state, its place, its cause and, for a failure, its error. */
export interface Change {
  readonly to: ResidencyState;
  readonly place: MemoryPlace | null;
  readonly cause: MemoryCause;
  readonly error?: { readonly code: string; readonly message: string; readonly note?: string };
}

/** The table of parts: the chosen and held ones, their residency, the ring, and the status they make. */
export interface PartTable {
  get(key: MemoryPartKey): Tracked | undefined;
  all(): Tracked[];
  /** The part of a descriptor, created when new (absent, not chosen), with the switch type its builder gave it (absent: its role's). */
  upsert(spec: EnginePart, loadType?: LoadType): Tracked;
  /** The engine's own VRAM in MiB: its reserved memory, held parts included, and its CUDA context. */
  engineMb(): number;
  /** Whether any engine part (the LLM is none) is in memory or on its way: not absent, not failed. */
  engineHolds(): boolean;
  /** Whether the engine process is up and ready, as the supervisor last reported it. */
  engineReady(): boolean;
  /**
   * Drops a part that is absent, not chosen, not the LLM and needed by no job, so the table keeps only what the window
   * shows: a part waiting jobs need stays listed, so «Завантажити потрібне» has it to load whatever the panel chose.
   */
  forget(key: MemoryPartKey): void;
  reading(): Reading | undefined;
  setReading(reading: Reading): void;
  /** The engine's lifecycle as the supervisor reports it; the alert is the table's own (`markExit`). */
  setEngine(engine: EngineLife | null): void;
  /** The environment's state (`environment.status`): why there is no engine to start, when there is none; a change of that is announced. */
  readonly setInstall: (install: EnvironmentStatus['state']) => void;
  /**
   * An engine exit took `lost` parts out of memory: the alert row stands when a job needs one of them, until the
   * next load starts (`clearAlert`) or `ALERT_MS` pass. Its count of waiting jobs is read live.
   */
  markExit(by: 'cuda' | 'crash' | 'stop', at: string, lost: readonly MemoryPartKey[]): void;
  /** Drops the alert row: a load has started. */
  clearAlert(): void;
  /** Writes a residency change; a change of state, or a pressure cause, goes to the ring and to `memory.changed`. */
  record(part: Tracked, change: Change): void;
  /** Sets where a part is meant to sit; a change is announced (`memory.changed` without a transition). */
  setPlacement(part: Tracked, placement: MemoryPlacement | null): void;
  /** Whether the part's type is «Автоматично» now, read from the settings (`Tracked.auto` is as the last `choose` left it). */
  autoOf(part: Tracked): boolean;
  /** Where the part is chosen to load (its stored place, else its group's), whatever the switch says; `ram` for a part that computes on the CPU. */
  whereOf(part: Tracked): MemoryPlacement;
  /** Sets (or clears) the room of a part's last refused load; a change is announced, so a refusal nobody awaits shows on the row. */
  setRoom(part: Tracked, room: Room | undefined): void;
  recent(key: MemoryPartKey): Transition[];
  /**
   * The room the judgement sees now: our parts in VRAM, the LLM, the free GPU and RAM less what is loading; `except` leaves
   * one part's own pending load out.
   */
  snapshot(except?: MemoryPartKey): RoomSnapshot;
  status(): ModelMemory;
}

/** The engine's lifecycle the window shows: the supervisor's state. */
export type EngineLife = Pick<NonNullable<ModelMemory['engine']>, 'state'>;

/** How long the engine-exit alert stands when no load starts. */
export const ALERT_MS = 10 * MINUTE_MS;

/** An engine exit the window still tells (the alert row): who ended the engine and when. */
export interface ExitAlert {
  readonly by: 'cuda' | 'crash' | 'stop';
  readonly at: string;
}

/** The mutable state the table's functions share. */
export interface TableContext {
  readonly deps: PartTableDeps;
  readonly hooks: PartTableHooks;
  readonly parts: Map<MemoryPartKey, Tracked>;
  readonly ring: Transition[];
  current: Reading | undefined;
  /** The engine's last answered reserve in MiB, kept while it runs and does not answer (starting its route, slow under a load); 0 once it stops. */
  reserveMb: number;
  /** The engine's load under way as it last told, kept across a reading with no reply; cleared when the engine stops. */
  loadingNow: NonNullable<EngineReading>['loading'];
  engine: EngineLife | null;
  /** The environment's state as it was last told (`setInstall`): the one source of why there is no engine; undefined until told. */
  install: EnvironmentStatus['state'] | undefined;
  alert: ExitAlert | undefined;
}
