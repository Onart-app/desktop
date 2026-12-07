// The system module's fakes: a fixed clock, manual timers, fake GPU, memory and disk probes, and sequential ids.

import { ID_PREFIXES, ID_RANDOM_LENGTH } from '@onart/contracts';

export { makeSpecFiles, sha256OfText } from './spec-files.ts';
export { HARDWARE_CLASSES, fakeHardwareProbe, installedTorchOn, onWindows10 } from './hardware.ts';
export type { HardwareClass } from './hardware.ts';

import type {
  Clock,
  DiskProbe,
  GpuProbe,
  IdGen,
  IdKind,
  IdOf,
  MemoryProbe,
  StatusSources,
  Timers,
} from '../application/ports.ts';
import type { GpuStatus, MemoryStatus } from '@onart/contracts';

/** A `Clock` fake that stands still at `iso` until `set` moves it. */
export const makeFixedClock = (iso: string): Clock & { set(next: string): void } => {
  let now = new Date(iso);
  return {
    now: () => new Date(now),
    set: (next) => {
      now = new Date(next);
    },
  };
};

/** A `StatusSources` fake: an idle studio with a stopped engine of `engineKind`, no GPU and no memory reading. */
export const makeIdleStatusSources = (engineKind: string): StatusSources => ({
  engine: () => ({ kind: engineKind, state: 'stopped', model: null }),
  queue: () => ({
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
  }),
  gpu: () => Promise.resolve(null),
  memory: () => null,
  cpu: () => null,
  maintenance: () => null,
  disks: () => Promise.resolve([]),
  hardware: () => Promise.resolve(undefined),
});

/**
 * An `IdGen` fake: `<prefix>_` plus a counter padded to `ID_RANDOM_LENGTH` digits, one counter
 * per fake (`prj_0000000001`, `thr_0000000002`, …), so tests can predict every ID.
 */
export const makeSequentialIds = (): IdGen => {
  let counter = 0;
  return {
    next: <K extends IdKind>(kind: K): IdOf<K> => {
      counter += 1;
      // A template literal widens to `string`; prefix + `_` is exactly `IdOf<K>`.
      return `${ID_PREFIXES[kind]}_${String(counter).padStart(ID_RANDOM_LENGTH, '0')}` as IdOf<K>;
    },
  };
};

/** A `GpuProbe` fake: `reading` is what `read` answers (null = no nvidia-smi); `reads` counts. */
export const makeFakeGpu = (
  reading: GpuStatus | null,
): GpuProbe & { reading: GpuStatus | null; reads: number } => {
  const probe = {
    reading,
    reads: 0,
    read: () => {
      probe.reads += 1;
      return Promise.resolve(probe.reading);
    },
  };
  return probe;
};

/** A `MemoryProbe` fake: `reading` is what `read` answers (null = unreadable); `reads` counts. */
export const makeFakeMemory = (
  reading: MemoryStatus | null,
): MemoryProbe & { reading: MemoryStatus | null; reads: number } => {
  const probe = {
    reading,
    reads: 0,
    read: () => {
      probe.reads += 1;
      return probe.reading;
    },
  };
  return probe;
};

/** A `DiskProbe` fake over a table of path prefix → usage; an unknown path throws. */
export const makeFakeDiskProbe = (
  volumes: Readonly<Record<string, { freeBytes: number; totalBytes: number }>>,
): DiskProbe => ({
  usage: (path) => {
    const volume = volumes[path.slice(0, 2).toUpperCase()];
    return volume === undefined
      ? Promise.reject(new Error(`no such volume: ${path}`))
      : Promise.resolve(volume);
  },
});

/** `Timers` driven by hand: `advance(ms)` runs what came due, in order; `pending` counts the rest. */
export interface ManualTimers extends Timers {
  /** Moves time forward and runs every timer that came due (one that a run schedules too). */
  advance(ms: number): void;
  readonly pending: () => number;
}

/** Builds `ManualTimers` at time 0. */
export const makeManualTimers = (): ManualTimers => {
  let now = 0;
  let order = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    after: (ms, run) => {
      order += 1;
      const id = order;
      timers.set(id, { at: now + ms, run });
      return () => {
        timers.delete(id);
      };
    },
    advance: (ms) => {
      const target = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= target);
        const first = due.sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
        if (first === undefined) {
          break;
        }
        now = Math.max(now, first[1].at);
        timers.delete(first[0]);
        first[1].run();
      }
      now = target;
    },
    pending: () => timers.size,
  };
};
