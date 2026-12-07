import type { ProcessInfo, Sleep } from './ports.ts';
import type { ProcessFacts } from '../domain/process-facts.ts';

// The pieces every supervisor of a child process shares (the studio's llama-server, the MCP server): the lane that keeps one
// state change at a time, the quiet act, the verified kill that clears the record only once the process is gone and
// remembers one that is not, and the reap of a record a crashed studio left. What differs stays in each supervisor: how it
// asks a process to go (a closed stdin, or the record's facts alone) and what a state is.

/** Hears a failure that is no state of ours (a record that could not be cleared, a kill that threw). */
export type ErrorSink = ((error: unknown) => void) | undefined;

/** Runs `work` and hands its failure to `onError`: the act is best-effort and must not stop what called it. */
export const quietly = async (onError: ErrorSink, work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (error) {
    onError?.(error);
  }
};

/** One state change at a time: start, stop and crash handling of a supervisor never interleave. */
export interface SerialLane {
  /** Runs `work` after everything queued before it, whether that succeeded or not. */
  run<T>(work: () => Promise<T>): Promise<T>;
  /** Resolves when everything queued so far has finished. */
  settled(): Promise<void>;
}

/** Builds an empty {@link SerialLane}. */
export const makeSerialLane = (): SerialLane => {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run: (work) => {
      const next = tail.then(work, work);
      tail = next.catch(() => undefined);
      return next;
    },
    settled: async () => {
      await tail;
    },
  };
};

/** What {@link endsWithin} waits on: a handle whose `exited()` settles once the process ended. */
interface Exiting {
  exited(): Promise<unknown>;
}

/** What `exited` settles with if the process ends within `ms`, else `undefined`: its own exit against the sleep. */
export const exitWithin = <T>(
  exited: Promise<T>,
  ms: number,
  sleep: Sleep,
): Promise<T | undefined> => Promise.race([exited, sleep(ms).then(() => undefined)]);

/** Whether the process ends within `ms`. */
export const endsWithin = async (handle: Exiting, ms: number, sleep: Sleep): Promise<boolean> =>
  (await exitWithin(handle.exited(), ms, sleep)) !== undefined;

/** A process a supervisor may have to end: one it started, or one only a crashed studio's record names (no handle). */
export interface Killable<H> {
  readonly facts: ProcessFacts;
  readonly handle: H | undefined;
  /** The process ended. */
  exited: boolean;
  /** We are ending it on purpose: its exit is no crash. */
  planned: boolean;
}

/** The process a record names, to end at the next start: it has no handle to wait on. */
export const unattached = <H>(facts: ProcessFacts): Killable<H> => ({
  facts,
  handle: undefined,
  exited: false,
  planned: true,
});

/** Where a supervisor remembers a process a kill could not end: no second server starts beside it. */
export interface StuckHolder<H> {
  stuck: Killable<H> | undefined;
}

/** What a kill needs of its supervisor. */
export interface KillDeps {
  readonly records: { clear(): Promise<void> };
  readonly onError?: ErrorSink;
}

/**
 * Ends the process with `end` (the supervisor's own manners; it answers whether the process is gone) and clears the record
 * only once it is known to be gone, so a process that could not be ended is still reaped by the next boot. A process that is
 * not gone is remembered in `holder.stuck`, and the supervisor's start will not run beside it. Answers whether it is gone.
 */
export const killRun = async <H>(
  holder: StuckHolder<H>,
  deps: KillDeps,
  run: Killable<H>,
  end: () => Promise<boolean>,
): Promise<boolean> => {
  run.planned = true;
  const ended = run.exited || (await end());
  if (ended) {
    run.exited = true;
    if (holder.stuck === run) {
      holder.stuck = undefined;
    }
    await quietly(deps.onError, () => deps.records.clear());
  } else {
    holder.stuck = run;
  }
  return ended;
};

/** What a verified kill needs. */
export interface TerminateDeps {
  readonly info: Pick<ProcessInfo, 'terminate'>;
  readonly onError?: ErrorSink;
}

/**
 * Ends the process by its facts, which `terminate` re-checks (PID, start time, exe). `true` once it answered (`terminated`,
 * `gone`, or `mismatch`: the PID is someone else's now); `false` when it threw, which means the process is still alive.
 */
export const endByFacts = async (deps: TerminateDeps, facts: ProcessFacts): Promise<boolean> => {
  try {
    await deps.info.terminate(facts);
    return true;
  } catch (error) {
    deps.onError?.(error);
    return false;
  }
};

/** What {@link reapRecordedProcess} needs. */
export interface ReapDeps extends TerminateDeps {
  readonly records: {
    read(): Promise<{ readonly facts: ProcessFacts } | undefined>;
    clear(): Promise<void>;
  };
}

/**
 * At boot: ends the process the record names (a crashed studio left it) after `terminate` re-checks its facts, and clears the
 * record once `terminate` answered. When the process cannot be ended the record stays, so it is not forgotten, and its facts
 * come back for the supervisor to hold as `stuck` (see {@link unattached}); otherwise `undefined`.
 */
export const reapRecordedProcess = async (deps: ReapDeps): Promise<ProcessFacts | undefined> => {
  const record = await deps.records.read().catch(() => undefined);
  if (record === undefined) {
    return undefined;
  }
  if (!(await endByFacts(deps, record.facts))) {
    return record.facts;
  }
  await quietly(deps.onError, () => deps.records.clear());
  return undefined;
};
