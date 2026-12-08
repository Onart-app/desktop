// The queue module's fakes: in-memory jobs, a fake part memory, and the dependencies of a fake lane.

import { AppError, PAUSED_REASON } from '@onart/contracts';

import { unknownPartError } from '../../memory/index.ts';

import type { JobFilter, JobRecord, JobRepository, PartMemory } from '../application/ports.ts';
import type { JobState, MemoryCause, MemoryPartKey, MemoryPlacement } from '@onart/contracts';
import type { RoomSnapshot } from '../../memory/index.ts';

/** An in-memory `JobRepository`; `records` is what it keeps, in insert order. */
interface MemoryJobs extends JobRepository {
  readonly records: JobRecord[];
}

/** A filter field that is absent matches everything; one that is set matches only its value. */
const wanted = <T>(want: T | undefined, have: T): boolean => want === undefined || want === have;

/** Without `states` every state matches. */
const inStates = (states: readonly JobState[] | undefined, state: JobState): boolean =>
  states === undefined || states.includes(state);

/** Builds an empty `MemoryJobs`: newest first on `list`, like the SQLite one. */
export const makeMemoryJobs = (): MemoryJobs => {
  const records: JobRecord[] = [];
  const index = (id: string): number => records.findIndex((record) => record.job.id === id);
  return {
    records,
    insert: (record) => {
      if (index(record.job.id) !== -1) {
        throw new AppError('CONFLICT', `Job ${record.job.id} already exists`);
      }
      records.push(record);
    },
    update: (job) => {
      const at = index(job.id);
      const old = records[at];
      if (old === undefined) {
        throw new AppError('NOT_FOUND', `No job ${job.id}`);
      }
      records[at] = { ...old, job };
    },
    joinCard: (id, cardId) => {
      const old = records[index(id)];
      if (old?.job.state === 'queued') {
        records[index(id)] = {
          ...old,
          job: { ...old.job, cardId, batch: true },
          resolved: { ...old.resolved, cardId, batch: true },
        };
      }
    },
    findById: (id) => records[index(id)]?.job,
    findRecord: (id) => records[index(id)],
    list: (filter: JobFilter) =>
      records
        .filter(({ job, postprocess }) =>
          [
            wanted(filter.author, job.author),
            wanted(filter.projectId, job.projectId),
            wanted(filter.threadId, job.threadId),
            wanted(filter.turnId, job.turnId),
            inStates(filter.states, job.state),
            filter.kind !== 'generate' || postprocess === undefined,
          ].every(Boolean),
        )
        .map((record) => record.job)
        .reverse()
        .slice(0, filter.limit),
  };
};

/** What a fake memory was asked to do, in order: the act and its keys and place. */
export interface MemoryAsked {
  readonly act: 'load' | 'unload' | 'offload' | 'park' | 'engine-exit';
  readonly keys: readonly MemoryPartKey[];
  readonly to?: MemoryPlacement | 'none';
  readonly cause?: MemoryCause;
}

/** An in-memory `PartMemory` with a changeable room. A part is held unless it is `absent`; a load clears its absence. */
export interface FakePartMemory extends PartMemory {
  /** The parts that are not in memory now. */
  readonly absent: Set<MemoryPartKey>;
  /** Every act asked, in order. */
  readonly asked: MemoryAsked[];
  /** How many times a pause took the loads off (`takeLoadsOff`); the load in flight then ends `CANCELLED` `paused`. */
  readonly takeOffs: () => number;
  /** How many times the release of a pause asked for the loads back (`giveLoadsBack`). */
  readonly gaveBack: () => number;
  /** Every switch of model a job applied (`switchTo`): its parts' keys, its model, and how many acts were asked before it. */
  readonly switched: {
    readonly keys: readonly MemoryPartKey[];
    readonly by: string;
    readonly after: number;
  }[];
  /** Tells the subscribers that memory changed, as after a load, an unload or an engine exit. */
  readonly changed: (cause?: MemoryCause) => void;
  /** Registers keys the lane may ask about; a key is held when it is known and not absent. */
  readonly know: (keys: readonly MemoryPartKey[]) => void;
  /** The next load does not land until `finish`: its keys are loading meanwhile, and its signal aborts it. */
  readonly holdNext: () => void;
  /** Lands every held load (each key held, the subscribers told). */
  readonly finish: () => void;
  /** The LLM was parked (`parkLlm`): its VRAM reads free from now on. */
  readonly parked: () => boolean;
  /** Parts leave memory (`to: none`) or step to RAM, as the real memory's unload does at a turn; the subscribers are told. */
  readonly unload: (
    keys: readonly MemoryPartKey[],
    to: 'ram' | 'none',
    cause: MemoryCause,
  ) => Promise<void>;
}

/** What `makeFakePartMemory` needs: what starts absent, what a load refuses, and the room's holders. */
export interface FakePartMemoryOptions {
  readonly absent?: readonly MemoryPartKey[] | undefined;
  /**
   * A load to `ram` (and `auto`, which falls back to RAM) is refused: `GPU_BUSY` with `details.reason` `no-room`. `fixed`: the
   * refusal is of a place the user fixed (`details.room.fixed`), whatever the load asks.
   */
  readonly refuse?:
    { readonly vram?: boolean; readonly ram?: boolean; readonly fixed?: boolean } | undefined;
  /** Every load fails as the engine's does (`ENGINE_FAILED` oom), and memory changes: the part now reads failed. */
  readonly fail?: boolean | undefined;
  /** Parts the memory does not table: a load naming one is refused as the real memory does (`NOT_FOUND` `unknown-part`). */
  readonly unknown?: readonly MemoryPartKey[] | undefined;
  /** The free VRAM the room reads now; `null` for no reading. Absent: 8000 MB. */
  readonly gpuFreeMb?: (() => number | null) | undefined;
  /** A holder of VRAM that is not ours, named in the room (the LLM, or another program). */
  readonly llmMb?: number | undefined;
  /** The LLM is placed `auto`: `parkLlm` parks it (the room then reads its VRAM free). Absent: it is not the studio's to park. */
  readonly llmParkable?: boolean | undefined;
  /** The GPU's total memory the room reads. Absent: 12 288 MB. */
  readonly gpuTotalMb?: number | undefined;
  /** The OOM recovery's `offloadAll` is refused `CONFLICT` (`in-use`), as the real memory refuses a part a job still uses. */
  readonly offloadRefused?: boolean | undefined;
  /** The size and the VRAM now of each part the judged job uses. Absent: 0 and 0 (a part that weighs nothing). */
  readonly partMb?:
    | {
        readonly sizeMb: number;
        readonly vramMb: number;
        /** Where the part is placed: `auto` when absent. */
        readonly placement?: MemoryPlacement;
      }
    | undefined;
  /** The figures of a part by its key, over `partMb`: a job whose parts differ (its model on the card, its encoder in RAM). */
  readonly partsMb?:
    Readonly<Record<MemoryPartKey, NonNullable<FakePartMemoryOptions['partMb']>>> | undefined;
  /** The engine's own VRAM (its context and our parts in it), which the room does not count as other programs'. Absent: 0. */
  readonly engineMb?: number | undefined;
}

/** The room a fake memory reads: a 12 GB GPU with `readFree` free, RAM roomy, our parts in use as the job names them. */
const readRoom = (
  inUse: readonly MemoryPartKey[],
  options: FakePartMemoryOptions,
  readFree: () => number | null,
  parked: boolean,
): Promise<RoomSnapshot> => {
  const raw = readFree();
  const freeMb = raw === null ? null : raw + (parked ? (options.llmMb ?? 0) : 0);
  return Promise.resolve({
    gpu: freeMb === null ? null : { totalMb: options.gpuTotalMb ?? 12288, freeMb },
    ram: { freeMb: 60000 },
    ours: inUse.map((key) => {
      const part = options.partsMb?.[key] ?? options.partMb;
      return {
        key,
        name: key,
        vramMb: part?.vramMb ?? 0,
        sizeMb: part?.sizeMb ?? 0,
        inUse: true,
        placement: part?.placement ?? 'auto',
      };
    }),
    llm:
      options.llmMb === undefined || parked
        ? null
        : {
            name: 'Qwen 3.8 27B',
            vramMb: options.llmMb,
            parkable: options.llmParkable === true,
          },
    engineMb: options.engineMb ?? 0,
    engineCacheMb: 0,
    foreign: [],
  });
};

/**
 * The loads of a fake memory that can be held: `holdNext` makes the next load wait until `finish` lands it, its keys loading
 * meanwhile; its signal aborts it with `CANCELLED`, as the engine's load does.
 */
const makeHeldLoads = (absent: Set<MemoryPartKey>, changed: () => void) => {
  const loadingKeys = new Set<MemoryPartKey>();
  let holdNextLoad = false;
  let taken = 0;
  let gave = 0;
  const landings: { readonly land: () => void; readonly off: () => void }[] = [];
  const hold = (keys: readonly MemoryPartKey[], signal: AbortSignal): Promise<void> => {
    for (const key of keys) {
      loadingKeys.add(key);
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const end = (error?: AppError): void => {
        if (settled) {
          return;
        }
        settled = true;
        for (const key of keys) {
          loadingKeys.delete(key);
          if (error === undefined) {
            absent.delete(key);
          }
        }
        changed();
        if (error === undefined) resolve();
        else reject(error);
      };
      landings.push({
        land: () => {
          end();
        },
        off: () => {
          end(
            new AppError('CANCELLED', 'The load was taken off', {
              details: { reason: PAUSED_REASON },
            }),
          );
        },
      });
      signal.addEventListener('abort', () => {
        end(new AppError('CANCELLED', 'The load was cancelled'));
      });
    });
  };
  return {
    loading: (): ReadonlySet<MemoryPartKey> => new Set(loadingKeys),
    holdNext: (): void => {
      holdNextLoad = true;
    },
    finish: (): void => {
      for (const { land } of landings.splice(0)) {
        land();
      }
    },
    /** A pause's take-off: the load in flight ends as the bridge's does, `CANCELLED` `paused`, and lands nothing. */
    takeLoadsOff: (): void => {
      taken += 1;
      for (const { off } of landings.splice(0)) {
        off();
      }
    },
    takeOffs: (): number => taken,
    /** The release of a pause: nothing is held in a fake, so it only counts. */
    giveLoadsBack: (): void => {
      gave += 1;
    },
    gaveBack: (): number => gave,
    /** The held load of `keys` when one is armed (the arming is used up), else undefined: the load runs at once. */
    take: (keys: readonly MemoryPartKey[], signal: AbortSignal): Promise<void> | undefined => {
      if (!holdNextLoad) {
        return undefined;
      }
      holdNextLoad = false;
      return hold(keys, signal);
    },
  };
};

/** The engine process is gone with its parts: every known part leaves memory, and the exit is asked as an act. */
const exitEngine = (
  by: 'cuda' | 'crash' | 'stop',
  fake: {
    known: ReadonlySet<MemoryPartKey>;
    absent: Set<MemoryPartKey>;
    asked: MemoryAsked[];
    changed: (cause?: MemoryCause) => void;
  },
): void => {
  const { known, absent, asked, changed } = fake;
  const keys = [...known];
  const cause: MemoryCause = { kind: 'engine-exit', by, at: '2026-10-16T12:00:00.000Z' };
  asked.push({ act: 'engine-exit', keys, cause });
  for (const key of keys) {
    absent.add(key);
  }
  changed(cause);
};

/** What a load of the fake answers before it holds anything: no room (`refuse`), or the engine's failure (`fail`). */
const loadErrorOf = (options: FakePartMemoryOptions, to: MemoryPlacement): AppError | undefined => {
  if (options.refuse?.fixed === true) {
    return new AppError('GPU_BUSY', 'No room to load in VRAM', {
      details: {
        reason: 'no-room',
        room: {
          needMb: 9000,
          freeMb: 4000,
          holders: [],
          canOffload: false,
          note: 'no-vram',
          fixed: true,
        },
      },
    });
  }
  if (options.refuse?.[to === 'auto' ? 'ram' : to] === true) {
    return new AppError('GPU_BUSY', `No room to load in ${to}`, {
      details: { reason: 'no-room', to },
    });
  }
  if (options.fail === true) {
    return new AppError('ENGINE_FAILED', 'CUDA out of memory while the part loaded', {
      details: { kind: 'oom' },
    });
  }
  return undefined;
};

/** The switches of model a fake memory was asked for: what the real memory releases is the memory module's own test; `after` places a call among the acts asked. */
const makeSwitching = (asked: readonly MemoryAsked[]) => {
  const switched: FakePartMemory['switched'] = [];
  return {
    switched,
    switchTo: (parts: readonly { readonly key: MemoryPartKey }[], by: string): Promise<void> => {
      switched.push({ keys: parts.map((part) => part.key), by, after: asked.length });
      return Promise.resolve();
    },
  };
};

/** The LLM's parking in a fake memory: parks it when it is the studio's to park (`llmParkable`) and not parked yet. */
const makeParking = (
  options: FakePartMemoryOptions,
  asked: MemoryAsked[],
  changed: (cause?: MemoryCause) => void,
) => {
  let parked = false;
  return {
    parked: (): boolean => parked,
    park: (cause: MemoryCause): Promise<boolean> => {
      if (options.llmParkable !== true || parked) {
        return Promise.resolve(false);
      }
      asked.push({ act: 'park', keys: ['llm'], cause });
      parked = true;
      changed(cause);
      return Promise.resolve(true);
    },
  };
};

/** What the real memory answers an offload of a part a job still uses. */
const inUseRefusal = (): AppError =>
  new AppError('CONFLICT', 'The part is in use', { details: { reason: 'in-use' } });

/** Builds a fake memory: a 12 GB GPU with the free VRAM it reads, RAM roomy, nothing of ours in VRAM. */
export const makeFakePartMemory = (options: FakePartMemoryOptions = {}): FakePartMemory => {
  const absent = new Set<MemoryPartKey>(options.absent ?? []);
  const known = new Set<MemoryPartKey>();
  const asked: MemoryAsked[] = [];
  const listeners = new Set<(cause?: MemoryCause) => void>();
  const readFree = options.gpuFreeMb ?? (() => 8000);
  const changed = (cause?: MemoryCause): void => {
    for (const listener of [...listeners]) {
      listener(cause);
    }
  };
  const switching = makeSwitching(asked);
  const { take, ...heldLoads } = makeHeldLoads(absent, changed);
  const parking = makeParking(options, asked, changed);
  const memory: FakePartMemory = {
    parked: parking.parked,
    absent,
    asked,
    changed,
    know: (keys) => {
      for (const key of keys) {
        known.add(key);
      }
    },
    held: () => new Set([...known].filter((key) => !absent.has(key))),
    ...heldLoads,
    knows: (key) => options.unknown?.includes(key) !== true,
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    room: (inUse) => readRoom(inUse, options, readFree, parking.parked()),
    parkLlm: parking.park,
    ...switching,
    load: (keys, to, cause, signal) => {
      asked.push({ act: 'load', keys, cause, ...(to === undefined ? {} : { to }) });
      const strange = keys.find((key) => options.unknown?.includes(key) === true);
      const error =
        strange === undefined ? loadErrorOf(options, to ?? 'auto') : unknownPartError(strange);
      if (error !== undefined) {
        if (error.code === 'ENGINE_FAILED') {
          changed(); // the part now reads failed: a change of memory, as the real memory publishes it
        }
        return Promise.reject(error);
      }
      const heldLoad = take(keys, signal);
      if (heldLoad !== undefined) {
        return heldLoad;
      }
      for (const key of keys) {
        absent.delete(key);
      }
      changed();
      return Promise.resolve();
    },
    unload: (keys, to, cause) => {
      asked.push({ act: 'unload', keys, to, cause });
      if (to === 'none') {
        for (const key of keys) {
          absent.add(key);
        }
      }
      changed();
      return Promise.resolve();
    },
    offloadAll: (cause) => {
      asked.push({ act: 'offload', keys: [], cause });
      return options.offloadRefused === true ? Promise.reject(inUseRefusal()) : Promise.resolve();
    },
    engineStopped: (by) => {
      exitEngine(by, { known, absent, asked, changed });
    },
  };
  return memory;
};

/**
 * The model memory deps a scheduler takes (`memory`, `config`, `partsOf`), all off: nothing is absent, no «Автоматично»
 * switch is on and no job names a part. A test that builds its own scheduler spreads it in.
 */
export const makeFakeLaneDeps = (options: FakePartMemoryOptions = {}) => ({
  memory: makeFakePartMemory(options),
  config: { autoLoad: () => ({ diffusion: false, aux: false, llm: false }) },
  partsOf: () => [],
});
