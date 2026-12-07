import type { GpuStatus, MemoryStatus } from '@onart/contracts';

import type {
  Clock,
  GpuProbe,
  LlmReading,
  LlmResidency,
  MemoryEngine,
  MemoryProbe,
  ProcessMemory,
  ProcessReading,
  Timers,
} from './ports.ts';

/** A reading is reused for this long (on demand, coalesced, cached 1 s). */
const READ_CACHE_MS = 1000;
/** Each source of a reading answers within this long, or its figure is left out. */
const READ_TIMEOUT_MS = 1500;
/** While a transition is open, the probe reads every this long. */
const TRANSITION_POLL_MS = 1000;
/** A transition the route or the process never confirmed is given up after this long. */
const TRANSITION_GIVE_UP_MS = 120_000;

/** The engine's `memory()` answer (the engine port's `EngineMemory`). */
export type EngineReading = Awaited<ReturnType<MemoryEngine['memory']>>;

/**
 * One snapshot of the sources: the GPU, the RAM, the process table, the engine's held parts and the LLM. `fresh` is false when
 * the GPU did not answer in time. `engine` is `null` when the engine did not answer: the reconcile then keeps the last states
 * (it is not «nothing held»), and other programs' figure is not taken.
 */
export interface Reading {
  readonly at: string;
  readonly fresh: boolean;
  readonly gpu: GpuStatus | null;
  readonly ram: MemoryStatus | null;
  /** The process table last read for the RAM's share; `null` while there is none. */
  readonly processes: ProcessReading | null;
  readonly engine: EngineReading | null;
  readonly llm: LlmReading | null;
}

/** The sources the probe reads, and the listener every fresh reading goes to. */
export interface ProbeDeps {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly gpu: GpuProbe;
  readonly ram: MemoryProbe;
  readonly processes: ProcessMemory;
  readonly engine: Pick<MemoryEngine, 'memory'>;
  readonly llm: LlmResidency;
  readonly onReading: (reading: Reading) => void;
}

/** The probe: on-demand readings and the one timer a transition opens. */
export interface Probe {
  /** One reading: concurrent callers share the read in flight, and a reading younger than 1 s is reused. */
  read(): Promise<Reading>;
  /**
   * Reads every second while `pending()` holds (a load or a move the engine has not confirmed), then stops. At 120 s
   * `onTimeout` runs and the timer stops. One timer at most: a second call while one runs changes nothing.
   */
  follow(pending: () => boolean, onTimeout: () => void): void;
  /** Forgets the reading kept and drops a read in flight: the next `read` asks the sources again (after an act). */
  invalidate(): void;
  /** Ends the transition timer (at shutdown). */
  stop(): void;
}

/** The answer of a source that may time out: its value, or `{ ok: false }` when it did not answer in time or failed. */
type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

/** `work` settles within `READ_TIMEOUT_MS`, or the answer is `{ ok: false }`; a failure gives the same answer. */
const bounded = <T>(timers: Timers, work: Promise<T>): Promise<Answer<T>> =>
  new Promise((resolve) => {
    const cancel = timers.after(READ_TIMEOUT_MS, () => {
      resolve({ ok: false });
    });
    work.then(
      (value) => {
        cancel();
        resolve({ ok: true, value });
      },
      () => {
        cancel();
        resolve({ ok: false });
      },
    );
  });

/** Takes one reading from every source at once; the GPU's answer decides `fresh`. */
const takeReading = async (deps: ProbeDeps): Promise<Reading> => {
  const [gpu, engine] = await Promise.all([
    bounded(deps.timers, deps.gpu.read()),
    bounded(deps.timers, deps.engine.memory()),
  ]);
  return {
    at: deps.clock.now().toISOString(),
    fresh: gpu.ok,
    gpu: gpu.ok ? gpu.value : null,
    ram: deps.ram.read(),
    processes: deps.processes.read(),
    engine: engine.ok ? engine.value : null,
    llm: startingVram(deps.llm.read(), gpu.ok ? gpu.value : null),
  };
};

/**
 * The helper's VRAM while it starts: the free VRAM before its spawn less the free VRAM now. The one GPU lane means the growth
 * in between is its own, so its share grows reading by reading instead of jumping at `ready`.
 */
const startingVram = (llm: LlmReading | null, gpu: GpuStatus | null): LlmReading | null =>
  llm === null || gpu === null || llm.freeBeforeMb === undefined || llm.vramMb !== null
    ? llm
    : { ...llm, vramMb: Math.max(0, llm.freeBeforeMb - gpu.freeMb) };

/** The transition timer: its state and the one cancel that stops it. */
interface Follow {
  readonly start: (pending: () => boolean, onTimeout: () => void) => void;
  readonly stop: () => void;
}

/** The transition timer: one tick a second while `pending` holds, `read` on each, then given up at 120 s. */
const makeFollow = (clock: Clock, timers: Timers, read: () => Promise<Reading>): Follow => {
  let cancelTick: (() => void) | undefined;
  const nowMs = (): number => clock.now().getTime();
  const start = (pending: () => boolean, onTimeout: () => void): void => {
    if (cancelTick !== undefined) {
      return;
    }
    const startedMs = nowMs();
    const arm = (): void => {
      cancelTick = timers.after(TRANSITION_POLL_MS, () => {
        cancelTick = undefined;
        if (!pending()) {
          return;
        }
        if (nowMs() - startedMs >= TRANSITION_GIVE_UP_MS) {
          onTimeout();
          return;
        }
        void read()
          .catch(() => undefined)
          .then(() => {
            if (pending() && cancelTick === undefined) {
              arm();
            }
          });
      });
    };
    arm();
  };
  return {
    start,
    stop: () => {
      cancelTick?.();
      cancelTick = undefined;
    },
  };
};

/** Builds the probe over its sources. */
export const makeProbe = (deps: ProbeDeps): Probe => {
  let last: { readonly atMs: number; readonly reading: Reading } | undefined;
  let inflight: Promise<Reading> | undefined;
  /** Bumped by `invalidate`: a read that started before it is not applied (an act changed the sources since). */
  let generation = 0;
  const nowMs = (): number => deps.clock.now().getTime();

  const readNow = async (): Promise<Reading> => {
    const started = generation;
    const reading = await takeReading(deps);
    if (started === generation) {
      last = { atMs: nowMs(), reading };
      deps.onReading(reading);
    }
    return reading;
  };

  const read = (): Promise<Reading> => {
    if (last !== undefined && nowMs() - last.atMs < READ_CACHE_MS) {
      return Promise.resolve(last.reading);
    }
    if (inflight === undefined) {
      const pending: Promise<Reading> = readNow().finally(() => {
        if (inflight === pending) {
          inflight = undefined;
        }
      });
      inflight = pending;
    }
    return inflight;
  };

  const follow = makeFollow(deps.clock, deps.timers, read);
  return {
    read,
    follow: (pending, onTimeout) => {
      follow.start(pending, onTimeout);
    },
    invalidate: () => {
      generation += 1;
      last = undefined;
      inflight = undefined;
    },
    stop: () => {
      follow.stop();
    },
  };
};
