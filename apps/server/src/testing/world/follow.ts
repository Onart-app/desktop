/**
 * The world follows its shell: it exits when the process it was told to follow is gone, so an agent that dies, or a
 * shell that crashes, leaves no studio and no fake hosts behind. A PID alone proves nothing on Windows (PIDs are reused
 * within seconds), so the target is a PID with its start time and image path, and it counts as the same process only
 * while all three match. A recycled PID reads as gone, never as alive.
 */
import { isSameProcess } from '@onart/contracts';

import type { ProcessFacts } from '@onart/core';

/** The process to follow: what `describe(pid)` must keep answering for it to count as alive. */
export interface FollowTarget {
  readonly pid: number;
  /** UTC ISO text with milliseconds, as `ProcessInfo.describe` prints it. */
  readonly startedAt: string;
  /** The image path of the process (compared without letter case, Windows paths). */
  readonly exePath: string;
}

/** What one look at the followed process found. */
export type FollowVerdict = 'alive' | 'gone' | 'unknown';

/** Why the follower asked the world to leave. */
export type GoneReason =
  /** The PID has no process, or one with another start time or image path. */
  | 'gone'
  /** `describe` failed this many times in a row, so nothing could be vouched for. */
  | 'unverifiable'
  /** Nobody was named to follow within the grace period. */
  | 'never-followed';

/** What the follower needs from outside; every one is a fake in the tests. */
export interface FollowerDeps {
  /** The facts of a PID, or undefined for none (infra's `ProcessInfo.describe`). May throw. */
  readonly describe: (pid: number) => Promise<ProcessFacts | undefined>;
  /** Called once, when the followed process is gone. */
  readonly onGone: (reason: GoneReason) => void;
  /** Milliseconds between looks; 5000 by default. */
  readonly intervalMs?: number;
  /** Looks in a row that may fail before the world leaves; 12 by default (a minute at 5 s). */
  readonly maxUnknown?: number;
  /** Without a target after this many milliseconds the world leaves; unset: it waits for ever. */
  readonly graceMs?: number;
  readonly timers?: {
    setTimeout(run: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

/** A follower: name a process, and it calls `onGone` once when that process is gone. */
export interface Follower {
  /** Starts following `target` (replaces an earlier one) and begins looking. */
  follow(target: FollowTarget): void;
  /** The process being followed, if any. */
  current(): FollowTarget | undefined;
  /** One look now; resolves the verdict. Exposed for tests; the follower calls it on its own timer. */
  look(): Promise<FollowVerdict | 'idle'>;
  /** Stops looking and the grace timer; `onGone` is not called. */
  stop(): void;
}

/** True when `facts` describe the very process `target` names: core's one check, the same PID, start time and image path. */
const isTarget = (target: FollowTarget, facts: ProcessFacts): boolean =>
  isSameProcess(facts, target);

/** One look at the target: alive only while the PID still belongs to the same process; a failed look is unknown. */
const judge = async (
  target: FollowTarget,
  describe: FollowerDeps['describe'],
): Promise<FollowVerdict> => {
  let facts: ProcessFacts | undefined;
  try {
    facts = await describe(target.pid);
  } catch {
    return 'unknown';
  }
  return facts !== undefined && isTarget(target, facts) ? 'alive' : 'gone';
};

/**
 * Makes a follower. It looks every `intervalMs` once a target is named; `gone` ends it at once, `unknown` ends it only
 * after `maxUnknown` in a row (a PowerShell hiccup must not kill a working world, a permanently blind one must not live
 * for ever). With `graceMs`, a world nobody ever named a shell to leaves after that long.
 */
export const makeFollower = (deps: FollowerDeps): Follower => {
  const timers = deps.timers ?? {
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) => {
      clearTimeout(handle as NodeJS.Timeout);
    },
  };
  const intervalMs = deps.intervalMs ?? 5000;
  const maxUnknown = deps.maxUnknown ?? 12;
  const state: {
    target: FollowTarget | undefined;
    timer: unknown;
    unknowns: number;
    done: boolean;
  } = { target: undefined, timer: undefined, unknowns: 0, done: false };

  // read through functions: TypeScript would keep a property narrowed across the `await` in `look`
  const isDone = (): boolean => state.done;
  const isWatching = (watched: FollowTarget): boolean => state.target === watched;

  const finish = (reason: GoneReason): void => {
    if (!state.done) {
      state.done = true;
      timers.clearTimeout(state.timer);
      deps.onGone(reason);
    }
  };
  const schedule = (): void => {
    timers.clearTimeout(state.timer);
    state.timer = timers.setTimeout(() => {
      void look();
    }, intervalMs);
  };
  const look = async (): Promise<FollowVerdict | 'idle'> => {
    const watched = state.target;
    if (isDone() || watched === undefined) {
      return 'idle';
    }
    const verdict = await judge(watched, deps.describe);
    if (isDone() || !isWatching(watched)) {
      return verdict;
    }
    state.unknowns = verdict === 'unknown' ? state.unknowns + 1 : 0;
    if (verdict === 'gone') {
      finish('gone');
    } else if (state.unknowns >= maxUnknown) {
      finish('unverifiable');
    } else {
      schedule();
    }
    return verdict;
  };

  if (deps.graceMs !== undefined) {
    state.timer = timers.setTimeout(() => {
      if (state.target === undefined) {
        finish('never-followed');
      }
    }, deps.graceMs);
  }
  return {
    follow: (next) => {
      state.target = next;
      state.unknowns = 0;
      void look();
    },
    current: () => state.target,
    look,
    stop: () => {
      state.done = true;
      timers.clearTimeout(state.timer);
    },
  };
};
