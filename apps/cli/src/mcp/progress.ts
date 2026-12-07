import { TERMINAL_JOB_STATES } from '@onart/contracts';

import type { Job } from '@onart/contracts';

/** What a progress notification carries (the transport adds the token). */
export interface ProgressUpdate {
  /** Elapsed seconds since the call began; strictly increases. No `total`: the work has none. */
  readonly progress: number;
  readonly message: string;
}

/** How a call reports that it is alive and what it waits for. */
export interface Progress {
  /** A poll of a waiting turn: sends when the summary of its jobs changed. */
  readonly onJobs: (turnId: string, jobs: readonly Job[]) => void;
  /** A free-form status line (`feed wait_picks`): sends when it changed. */
  readonly report: (message: string) => void;
  /** Ends the heartbeat. Idempotent; reports after it send nothing. */
  readonly stop: () => void;
}

/** How a `Progress` is built; the tests pass fakes for the clock and the sink. */
export interface ProgressOptions {
  /** Delivers one notification; a failure is the transport's (the call may be over) and is ignored. */
  readonly send: (update: ProgressUpdate) => void | Promise<void>;
  /** Milliseconds clock; default `Date.now`. */
  readonly now?: () => number;
  /** Gap of the heartbeat that repeats the last message; default 15 s. */
  readonly heartbeatMs?: number;
}

/** Claude Code aborts a stdio call idle for 30 minutes; a message every 15 s keeps it alive. */
const HEARTBEAT_MS = 15_000;

/** The smallest step by which `progress` must grow when the clock did not move. */
const EPSILON = 0.001;

/** "trn_… 2/4 done; job_… running 12/30": the turn, how far its jobs are, and the one running. */
export function summarizeJobs(turnId: string, jobs: readonly Job[]): string {
  const count = (state: Job['state']): number => jobs.filter((job) => job.state === state).length;
  const done = count('done') + count('cached');
  const failed = count('failed');
  const cancelled = count('cancelled');
  const parts = [`${turnId} ${String(done)}/${String(jobs.length)} done`];
  if (failed > 0) {
    parts.push(`${String(failed)} failed`);
  }
  if (cancelled > 0) {
    parts.push(`${String(cancelled)} cancelled`);
  }
  const live = jobs.find((job) => !TERMINAL_JOB_STATES.includes(job.state));
  if (live !== undefined) {
    const { step, steps } = live.progress ?? {};
    const at = step !== undefined && steps !== undefined ? ` ${String(step)}/${String(steps)}` : '';
    return `${parts.join(', ')}; ${live.id} ${live.state}${at}`;
  }
  return parts.join(', ');
}

/**
 * Progress of one tool call (`notifications/progress`): one message per changed summary and
 * a heartbeat repeating the last one. The heartbeat starts with the first message and `stop()` clears it.
 */
export function createProgress(options: ProgressOptions): Progress {
  const now = options.now ?? Date.now;
  const began = now();
  let last = 0;
  let lastMessage: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;

  const emit = (message: string): void => {
    last = Math.max((now() - began) / 1000, last + EPSILON);
    try {
      void Promise.resolve(options.send({ progress: last, message })).catch(() => undefined);
    } catch {
      // The transport is gone: the call is over, nothing to tell.
    }
  };
  const report = (message: string): void => {
    if (stopped || message === lastMessage) {
      return;
    }
    lastMessage = message;
    emit(message);
    timer ??= setInterval(() => {
      if (lastMessage !== undefined) {
        emit(lastMessage);
      }
    }, options.heartbeatMs ?? HEARTBEAT_MS);
    timer.unref();
  };
  return {
    report,
    onJobs: (turnId, jobs) => {
      report(summarizeJobs(turnId, jobs));
    },
    stop: () => {
      stopped = true;
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    },
  };
}
