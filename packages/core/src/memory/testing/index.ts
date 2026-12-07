// The memory module's fakes: fake memory engines and LLM residency, a fake demand and GPU turn, and the GPU and RAM facts the tests use.

import { AppError } from '@onart/contracts';

import type { ChosenPart } from '../application/memory-service.ts';
import type { IdleMinutes } from '../domain/idle.ts';
import type {
  GpuTurn,
  LlmReading,
  LlmResidency,
  LlmServerState,
  MemoryConfig,
  MemoryEngine,
  PartDemand,
  ProcessMemory,
  ProcessReading,
  ProcessSample,
} from '../application/ports.ts';
import type {
  GpuStatus,
  LoadType,
  MemoryPartKey,
  MemoryPlacement,
  MemoryStatus,
} from '@onart/contracts';

const MIB = 1024 * 1024;

/** The engine's `memory()` answer and one held part of it (the engine port's `EngineMemory`, `EngineHeldPart`). */
type EngineMemory = Awaited<ReturnType<MemoryEngine['memory']>>;
type EngineHeldPart = EngineMemory['held'][number];

/** The user's 3090 with his Qwen 27B idle: 24 576 MiB total, 19 600 held by another program, 4 400 free, the room the judge's tests start from. */
export const QWEN_IDLE_GPU: GpuStatus = {
  name: 'NVIDIA GeForce RTX 3090',
  totalMb: 24576,
  freeMb: 4400,
  foreign: [{ pid: 4242, name: 'llama-server.exe' }],
  utilizationPct: 0,
};

/** The same GPU with nothing of ours or others in VRAM beyond the reserve (the Qwen server stopped). */
export const EMPTY_GPU: GpuStatus = { ...QWEN_IDLE_GPU, freeMb: 23900, foreign: [] };

/** A PC with 64 GB of RAM, mostly free. */
export const ROOMY_RAM: MemoryStatus = { totalMb: 65536, freeMb: 60000 };

/** The fake engine: holds parts in memory, sizes them from `sizesMb` (default 1 GiB), and counts its calls. */
export interface FakeMemoryEngine extends MemoryEngine {
  readonly calls: {
    readonly holds: string[];
    readonly offloads: string[];
    readonly releases: string[];
  };
  /** Held parts by key, as `memory()` reports them. */
  readonly held: Map<string, EngineHeldPart>;
  /** The allocator's reserve `memory()` reports, in bytes. */
  reservedBytes: number;
  /** The load under way `memory()` reports. */
  loading: EngineMemory['loading'];
  /** While true `memory()` never answers in time (it rejects): the engine is busy or its route not up. */
  silent: boolean;
}

/** The held entry of a part loaded into `place` (VRAM or RAM). */
const holdOf = (
  part: { readonly key: string; readonly class: string },
  place: 'vram' | 'ram',
  size: number,
): EngineHeldPart => ({
  key: part.key,
  class: part.class,
  sizeBytes: size,
  vramBytes: place === 'vram' ? size : 0,
});

/** A `MemoryEngine` fake; `sizesMb` names a part's size by key, the others are 1 GiB. */
export const makeFakeMemoryEngine = (
  sizesMb: Readonly<Record<string, number>> = {},
): FakeMemoryEngine => {
  const calls = { holds: [] as string[], offloads: [] as string[], releases: [] as string[] };
  const held = new Map<string, EngineHeldPart>();
  const sizeOf = (key: string): number => (sizesMb[key] ?? 1024) * MIB;
  const engine: FakeMemoryEngine = {
    calls,
    held,
    reservedBytes: 0,
    loading: undefined,
    silent: false,
    hold: (parts, place) => {
      for (const part of parts) {
        calls.holds.push(part.key);
        const entry = held.get(part.key);
        if (entry === undefined) {
          held.set(part.key, holdOf(part, place, sizeOf(part.key)));
        } else if (place === 'vram' && entry.vramBytes === 0) {
          held.set(part.key, holdOf(part, 'vram', entry.sizeBytes)); // a held part is moved up
        }
      }
      return Promise.resolve();
    },
    offload: (keys) => {
      for (const key of keys) {
        calls.offloads.push(key);
        const part = held.get(key);
        if (part !== undefined) {
          held.set(key, { ...part, vramBytes: 0 });
        }
      }
      return Promise.resolve();
    },
    release: (keys) => {
      for (const key of keys) {
        calls.releases.push(key);
        held.delete(key);
      }
      return Promise.resolve();
    },
    memory: (): Promise<EngineMemory> =>
      engine.silent
        ? Promise.reject(new Error('the engine did not answer'))
        : Promise.resolve({
            held: [...held.values()],
            untracked: [],
            reservedBytes: engine.reservedBytes,
            allocatedBytes: [...held.values()].reduce((total, part) => total + part.vramBytes, 0),
            loading: engine.loading,
          }),
  };
  return engine;
};

/** The studio's LLM fake: `load` answers ready with a 15 000 MiB delta (none on the CPU), `unload` and `park` stop it; all count. */
export interface FakeLlm extends LlmResidency {
  state: LlmServerState;
  vramMb: number | null;
  /** The free VRAM before the start under way, as the runtime tells it while the helper starts. */
  freeBeforeMb: number | undefined;
  parked: boolean;
  loads: number;
  unloads: number;
  parks: number;
  /** The `cpu` option of the last load. */
  lastCpu: boolean;
}

/** An `LlmResidency` fake that starts stopped. */
export const makeFakeLlm = (name = 'Qwen 3.8 27B'): FakeLlm => {
  const llm: FakeLlm = {
    state: 'stopped',
    vramMb: null,
    freeBeforeMb: undefined,
    parked: false,
    loads: 0,
    unloads: 0,
    parks: 0,
    lastCpu: false,
    read: (): LlmReading => ({
      name,
      state: llm.state,
      external: false,
      vramMb: llm.vramMb,
      ...(llm.freeBeforeMb === undefined ? {} : { freeBeforeMb: llm.freeBeforeMb }),
      stale: false,
      parked: llm.parked,
    }),
    load: (_signal, options) => {
      llm.loads += 1;
      llm.lastCpu = options?.cpu === true;
      llm.state = 'ready';
      llm.parked = false;
      llm.vramMb = llm.lastCpu ? null : 15000;
      return Promise.resolve();
    },
    unload: () => {
      llm.unloads += 1;
      llm.state = 'stopped';
      llm.parked = false;
      llm.vramMb = null;
      return Promise.resolve();
    },
    park: () => {
      llm.parks += 1;
      llm.state = 'stopped';
      llm.parked = true;
      llm.vramMb = null;
      return Promise.resolve();
    },
  };
  return llm;
};

/** A `ProcessMemory` fake: answers the reading a test sets, `null` (no process table) at first. */
export interface FakeProcessMemory extends ProcessMemory {
  /** The reading the next `read` answers; `null` is no reading. */
  reading: ProcessReading | null;
}

/** A fresh {@link FakeProcessMemory} with no reading. */
export const makeFakeProcessMemory = (reading: ProcessReading | null = null): FakeProcessMemory => {
  const fake: FakeProcessMemory = { reading, read: () => fake.reading };
  return fake;
};

/** The start `fakeProcess` gives every process. */
const FAKE_PROCESS_START = '2026-10-24T09:00:00.000Z';

/** One process of a fake process table: started at 2026-10-24T09:00:00Z (a test moves it with a spread), holding `privateMb`. */
export const fakeProcess = (
  pid: number,
  parentPid: number,
  name: string,
  privateMb: number,
): ProcessSample => ({ pid, parentPid, startedAt: FAKE_PROCESS_START, privateMb, name });

/** What a {@link FakeMemoryConfig} lets a test set: the switches and the chosen places, read live. */
export interface FakeMemoryConfig extends MemoryConfig {
  /** Sets the switches (a missing type stays) and calls the listeners, as a settings change does. */
  setAutoLoad(switches: Partial<ReturnType<MemoryConfig['autoLoad']>>): void;
  /** Sets the chosen place of a part and calls the listeners. */
  setPlace(key: MemoryPartKey, place: MemoryPlacement): void;
  /** Sets the place of a whole group (a load type) for the parts with none of their own, and calls the listeners. */
  setGroupPlace(loadType: LoadType, place: MemoryPlacement): void;
  /** Sets the ceilings (a missing one stays) and calls the listeners, as a settings change does. */
  setCaps(caps: Partial<ReturnType<MemoryConfig['caps']>>): void;
}

/** A `MemoryConfig` fake: every switch off, every place `auto`, the given idle minutes; a setter changes them and calls the listeners. */
export const makeFakeMemoryConfig = (minutes: IdleMinutes): FakeMemoryConfig => {
  let switches = { diffusion: false, aux: false, llm: false };
  let caps: ReturnType<MemoryConfig['caps']> = { ramMb: null, vramMb: null };
  const places = new Map<MemoryPartKey, MemoryPlacement>();
  const groups = new Map<LoadType, MemoryPlacement>();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  return {
    autoLoad: () => switches,
    where: (key, loadType) => places.get(key) ?? groups.get(loadType) ?? 'auto',
    idleMinutes: () => minutes,
    caps: () => caps,
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setAutoLoad: (next) => {
      switches = { ...switches, ...next };
      notify();
    },
    setPlace: (key, place) => {
      places.set(key, place);
      notify();
    },
    setGroupPlace: (loadType, place) => {
      groups.set(loadType, place);
      notify();
    },
    setCaps: (next) => {
      caps = { ...caps, ...next };
      notify();
    },
  };
};

/** The demand fake: the keys the jobs need, set with `setNeeded`; each change notifies. `setWaiting` sets the waiting count. */
export interface FakeDemand extends PartDemand {
  setNeeded(keys: readonly MemoryPartKey[]): void;
  setWaiting(count: number): void;
}

/** A `PartDemand` fake that needs nothing at first. */
export const makeFakeDemand = (): FakeDemand => {
  let needed = new Set<MemoryPartKey>();
  let waiting = 0;
  const listeners = new Set<() => void>();
  return {
    needed: () => needed,
    waiting: () => waiting,
    setWaiting: (count) => {
      waiting = count;
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setNeeded: (keys) => {
      needed = new Set(keys);
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
};

/** Lets the lane's queued promises run (the fakes answer at once). */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** One diffusion part as the chosen set names it, sized `sizeMb`. */
export const chosenDiffusion = (key: MemoryPartKey, sizeMb: number): ChosenPart => ({
  spec: { key, role: 'diffusion', class: 'UNETLoader' },
  name: key,
  models: ['qwen-image-2-1'],
  device: 'gpu',
  sizeMb,
  sizeFrom: 'file',
  auto: false,
});

/** The GPU turn fake: acts run at once, or wait while `hold` stands (a job holds the lane) and run at `endHold`, in order. */
export interface FakeTurn extends GpuTurn {
  /** A job holds the lane from now: an act asked for waits for `endHold`. */
  hold(): void;
  /** The job ended: the acts that waited run now, in the order they came. */
  endHold(): void;
  /** How many acts wait for their turn. */
  waiting(): number;
}

/** A `GpuTurn` fake with no job on the lane; the acts that waited for `endHold` take their turns one after another, as on the lane. */
export const makeFakeTurn = (): FakeTurn => {
  let holding = false;
  const queue: { readonly start: () => Promise<void> }[] = [];
  return {
    held: () => holding,
    hold: () => {
      holding = true;
    },
    endHold: () => {
      holding = false;
      void queue.splice(0).reduce((turns, entry) => turns.then(entry.start), Promise.resolve());
    },
    waiting: () => queue.length,
    run: (act, options) =>
      new Promise((resolve, reject) => {
        const start = (): Promise<void> =>
          act(new AbortController().signal)
            .then(({ answer, settled }) => {
              resolve(answer);
              return settled;
            })
            .catch(reject);
        if (!holding) {
          void start();
          return;
        }
        const entry = { start };
        queue.push(entry);
        options?.signal?.addEventListener(
          'abort',
          () => {
            const at = queue.indexOf(entry);
            if (at >= 0) {
              queue.splice(at, 1);
              reject(new AppError('CANCELLED', 'The act was cancelled before its turn'));
            }
          },
          { once: true },
        );
      }),
  };
};
