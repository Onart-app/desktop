import type { InstallBytes } from '@onart/contracts';
import type { InstallStepId } from './types.ts';

/** The least a download moves before another event tells it: the bar is not redrawn for every chunk. */
export const BYTES_EVENT_STEP = 512 * 1024;

/**
 * How long the announcements of the packages step are gathered before they are told: uv prints every file it will fetch within about a
 * second of the step's start, one line each, and the total should reach the screen once with all of them.
 */
const ANNOUNCE_GATHER_MS = 250;

/** The step whose announcements complete the total: the packages are about 98 % of what an install fetches. */
const TOTAL_STEP: InstallStepId = 'packages';

/** The steps whose downloads are files uv names (a package, a Python build): the open one is told by name; a source's tarball is not. */
const NAMED_STEPS: ReadonlySet<InstallStepId> = new Set(['python', 'packages']);

/** One download the run knows of. */
interface Download {
  readonly step: InstallStepId;
  readonly name: string;
  readonly size: number;
  done: number;
  ended: boolean;
}

/**
 * The bytes of one install run, as it learns them: each download is announced with its size before it starts (a source's pinned size,
 * the size uv prints for a file), reports what arrived, and ends. A download is known by its step and name. The total is the sum of
 * the sizes announced so far and the done the sum of what arrived, each only growing; a run counts afresh. Nothing is told before the
 * packages step has announced its files, so the total reaches the screen once, with them.
 */
export interface ByteMeter {
  /** A download of `size` bytes is about to start in `step`. */
  announce(step: InstallStepId, name: string, size: number): void;
  /** `received` bytes of the download have arrived (a smaller figure than before is ignored). */
  progress(step: InstallStepId, name: string, received: number): void;
  /** The download has arrived whole. */
  finish(step: InstallStepId, name: string): void;
  /** Every download of `step` has arrived: the command that fetched them ended well. */
  settle(step: InstallStepId): void;
  /** The run ended: nothing pending is told any more. */
  stop(): void;
}

/** What the meter reads of the run: the bytes so far, or undefined while none are to be told. */
export interface ByteTally {
  snapshot(): InstallBytes | undefined;
}

/** The bytes of `all` the downloads known so far, with the largest open named one; undefined while there is none. */
const snapshotOf = (all: readonly Download[]): InstallBytes | undefined => {
  if (all.length === 0) {
    return undefined;
  }
  const open = all
    .filter((one) => !one.ended && NAMED_STEPS.has(one.step))
    .sort((a, b) => b.size - a.size)[0];
  return {
    done: all.reduce((sum, one) => sum + one.done, 0),
    total: all.reduce((sum, one) => sum + one.size, 0),
    ...(open === undefined ? {} : { open: { name: open.name, size: open.size } }),
  };
};

/** Runs `fn` after `ms`; answers the call that takes it back. */
export type Schedule = (fn: () => void, ms: number) => () => void;

const realSchedule: Schedule = (fn, ms) => {
  const timer = setTimeout(fn, ms);
  timer.unref();
  return () => {
    clearTimeout(timer);
  };
};

/**
 * Builds the meter and the reading of it. `changed(step)` is told when the figures moved enough to be worth an event: for a new
 * announcement of the packages step once the burst is gathered, for an end at once, and for progress once {@link BYTES_EVENT_STEP}
 * more bytes arrived.
 */
export const makeByteMeter = (
  changed: (step: InstallStepId) => void,
  schedule: Schedule = realSchedule,
): { meter: ByteMeter; tally: ByteTally } => {
  const downloads = new Map<string, Download>();
  const key = (step: InstallStepId, name: string): string => `${step}:${name}`;
  let told = 0;
  /** The total is complete enough to be told: the packages step announced its files or ended. */
  let ready = false;
  let pending: (() => void) | undefined;
  const done = (): number => [...downloads.values()].reduce((sum, one) => sum + one.done, 0);
  const cancel = (): void => {
    pending?.();
    pending = undefined;
  };
  const tell = (step: InstallStepId): void => {
    cancel();
    ready ||= step === TOTAL_STEP;
    told = done();
    changed(step);
  };
  const end = (one: Download): void => {
    if (!one.ended) {
      one.ended = true;
      one.done = one.size;
      tell(one.step);
    }
  };
  return {
    meter: {
      announce: (step, name, size) => {
        if (downloads.has(key(step, name)) || size <= 0) {
          return;
        }
        downloads.set(key(step, name), { step, name, size, done: 0, ended: false });
        if (step === TOTAL_STEP) {
          cancel();
          pending = schedule(() => {
            pending = undefined;
            tell(step);
          }, ANNOUNCE_GATHER_MS);
        }
      },
      progress: (step, name, received) => {
        const one = downloads.get(key(step, name));
        if (one === undefined || one.ended || received <= one.done) {
          return;
        }
        one.done = Math.min(received, one.size);
        if (ready && done() - told >= BYTES_EVENT_STEP) {
          tell(step);
        }
      },
      finish: (step, name) => {
        const one = downloads.get(key(step, name));
        if (one !== undefined) {
          end(one);
        }
      },
      settle: (step) => {
        for (const one of downloads.values()) {
          if (one.step === step) {
            end(one);
          }
        }
        if (step === TOTAL_STEP) {
          tell(step);
        }
      },
      stop: cancel,
    },
    tally: { snapshot: () => (ready ? snapshotOf([...downloads.values()]) : undefined) },
  };
};
