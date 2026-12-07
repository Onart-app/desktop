import { setTimeout as sleep } from 'node:timers/promises';

import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  FrameSchema,
  JobSchema,
  PAUSED_REASON,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';

import { CliAbort, notFound } from './failure.ts';
import { askPoll, CHANGE_TIMEOUT_MS, queuePaused, succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, HelperBound, StudioContext } from './studio-call.ts';
import type { Frame, Job, SubmitResult } from '@onart/contracts';

/** How long a `--wait` may take and how often it looks at the jobs. */
export interface WaitSettings {
  readonly timeoutMs: number;
  /** What the timeout message names when `timeoutMs` is only what is left of a longer limit (a matrix's turns share one deadline); absent: `timeoutMs`. */
  readonly limitMs?: number;
  readonly pollMs: number;
}

/** How long a `--wait` may take when `--wait-timeout` is not given. */
export const DEFAULT_WAIT_SECONDS = 900;
/** The default gap between two looks at the jobs. */
const DEFAULT_POLL_MS = 1000;

/** Milliseconds in a second of `--wait-timeout`. */
const SECOND_MS = 1000;

/** `--wait-timeout` (seconds, default 15 minutes) and the poll interval as `WaitSettings`. */
export function waitSettings(
  waitTimeoutSeconds: number | undefined,
  io: Pick<CliEnvironment, 'pollMs' | 'secondMs'>,
): WaitSettings {
  return {
    timeoutMs: (waitTimeoutSeconds ?? DEFAULT_WAIT_SECONDS) * (io.secondMs ?? SECOND_MS),
    pollMs: io.pollMs ?? DEFAULT_POLL_MS,
  };
}

/**
 * The bound of a helper call a run makes before it submits (the area prompts of `--refine`): the run's own wait (`--wait-timeout`),
 * never below the least bound of a call that changes the studio, which counts the same seconds.
 */
export function helperBound(
  waitTimeoutSeconds: number | undefined,
  io: Pick<CliEnvironment, 'pollMs' | 'secondMs'>,
): HelperBound {
  const floor = (CHANGE_TIMEOUT_MS / SECOND_MS) * (io.secondMs ?? SECOND_MS);
  return {
    ms: Math.max(waitSettings(waitTimeoutSeconds, io).timeoutMs, floor),
    flag: '--wait-timeout',
  };
}

/** What `--wait` prints: the turn's jobs in submit order and the frames they made. */
interface TurnReport {
  readonly turnId: string;
  readonly warnings: readonly string[];
  readonly jobs: readonly Job[];
  /** Every frame a job made, with its files in Windows and WSL form. */
  readonly frames: readonly Frame[];
}

const isTerminal = (job: Job): boolean => TERMINAL_JOB_STATES.includes(job.state);

const describeJob = (job: Job): string => {
  const { progress } = job;
  const steps =
    progress?.step !== undefined && progress.steps !== undefined
      ? ` ${String(progress.step)}/${String(progress.steps)}`
      : '';
  return `${job.id} (seed ${String(job.seed)}) ${job.state}${steps}`;
};

/** How many times in a row a poll may fail before `--wait` gives up. */
const POLL_ATTEMPTS = 5;
/** The longest gap between two retries of a failed poll. */
const MAX_BACKOFF_MS = 5000;

/**
 * Runs a poll; when the studio does not answer (exit 4) tries again after a growing gap
 * (`pollMs`, doubled, at most 5 s), up to `POLL_ATTEMPTS` failures in a row. Any other
 * failure (the studio answered with an error) is final at once. A wait's status poll is an `askPoll`, so a late
 * answer is read and only a lost one counts as a failure.
 * @throws {CliAbort} with the last failure.
 */
export async function withRetries<T>(
  settings: Pick<WaitSettings, 'pollMs'> & { readonly signal?: AbortSignal },
  poll: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await poll();
    } catch (error) {
      const retry =
        error instanceof CliAbort &&
        error.failure.exitCode === EXIT_CODES.studioUnreachable &&
        attempt < POLL_ATTEMPTS;
      if (!retry) {
        throw error;
      }
      await sleep(
        Math.min(settings.pollMs * 2 ** (attempt - 1), MAX_BACKOFF_MS),
        undefined,
        signalOption(settings.signal),
      );
    }
  }
}

/** `sleep`'s options for an optional signal: an abort rejects the sleep with the signal's reason. */
const signalOption = (signal: AbortSignal | undefined): { signal?: AbortSignal } =>
  signal === undefined ? {} : { signal };

/** The retry settings of a wait: its poll gap and the context's cancellation. */
const retrying = (ctx: StudioContext, settings: WaitSettings) => ({
  pollMs: settings.pollMs,
  ...(ctx.signal && { signal: ctx.signal }),
});

/** The jobs of `turnId`, in the order the submit named them. */
async function turnJobs(ctx: StudioContext, submitted: SubmitResult): Promise<Job[]> {
  const jobs = await askPoll(ctx, 'jobs.list', JobSchema.array(), (client, options) =>
    client.jobs.list({ turnId: submitted.turnId, limit: 500 }, options),
  );
  const position = (job: Job): number => submitted.jobIds.indexOf(job.id);
  return jobs.sort((a, b) => position(a) - position(b));
}

/**
 * Prints each job whose line changed since the last poll, and once per wait a line when a job waits for a model that is not
 * in memory (the wait goes on until the load or its timeout). `told.model` is set once that line is printed.
 */
function logPoll(
  ctx: StudioContext,
  jobs: readonly Job[],
  seen: Map<string, string>,
  told: { model: boolean },
): void {
  for (const job of jobs) {
    const line = describeJob(job);
    if (seen.get(job.id) !== line) {
      seen.set(job.id, line);
      ctx.log(line);
    }
  }
  if (!told.model && jobs.some((job) => job.state === 'waiting_model')) {
    told.model = true;
    ctx.log(
      'a job waits for a model that is not in memory: onart load <model> brings it in; the wait goes on while a load is coming',
    );
  }
}

/** The jobs that wait for a model with no load coming: not an «Автоматично» load the queue will ask for, and none running (the sweep writes `waitingFor`). */
const stuckOnModel = (jobs: readonly Job[]): Job[] =>
  jobs.filter(
    (job) =>
      job.state === 'waiting_model' &&
      job.waitingFor?.kind === 'model' &&
      !job.waitingFor.auto &&
      !job.waitingFor.loading,
  );

/** How many polls in a row must read a job with no load coming before the wait gives up on it (one poll may be the instant before a load starts). */
const STUCK_POLLS = 2;

/** How a wait ended: every job ended, the time ran out, or a job waits for a load nothing will start. */
type WaitEnd = 'ended' | 'timeout' | 'no-load';

/** Looks at the turn's jobs every `pollMs` until all ended, a job waits for a load no one will start, or `timeoutMs` passed. */
async function pollUntilEnded(
  ctx: StudioContext,
  submitted: SubmitResult,
  settings: WaitSettings,
): Promise<{ jobs: Job[]; end: WaitEnd }> {
  const deadline = Date.now() + settings.timeoutMs;
  const seen = new Map<string, string>();
  const told = { model: false };
  let stuckPolls = 0;
  for (;;) {
    const jobs = await withRetries(retrying(ctx, settings), () => turnJobs(ctx, submitted));
    ctx.onJobs?.(submitted.turnId, jobs);
    logPoll(ctx, jobs, seen, told);
    if (jobs.length > 0 && jobs.every(isTerminal)) {
      return { jobs, end: 'ended' };
    }
    stuckPolls = stuckOnModel(jobs).length > 0 ? stuckPolls + 1 : 0;
    if (stuckPolls >= STUCK_POLLS) {
      return { jobs, end: 'no-load' };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { jobs, end: 'timeout' };
    }
    await sleep(Math.min(settings.pollMs, remaining), undefined, signalOption(ctx.signal));
  }
}

/**
 * The answer of a wait that found a job waiting for a model nothing will load by itself (a manual type, or a part «Авто» would not
 * place): exit 7 with the parts it needs, the command that loads them and the one that takes the job off. The job stays waiting: a
 * load later runs it. Loading is never done here.
 */
function noLoadComing(
  submitted: SubmitResult,
  jobs: readonly Job[],
  extra: Readonly<Record<string, unknown>>,
): CliOutcome {
  const stuck = stuckOnModel(jobs);
  const first = stuck[0];
  const keys = [
    ...new Set(
      stuck.flatMap((job) => (job.waitingFor?.kind === 'model' ? job.waitingFor.keys : [])),
    ),
  ];
  return {
    exitCode: EXIT_CODES.modelNotLoaded,
    error: {
      code: ERROR_CODES.MODEL_NOT_LOADED,
      message: `${String(stuck.length)} job(s) wait for a model that nothing will load by itself: load it, or take the job off; the job stays queued`,
      details: {
        ...extra,
        turnId: submitted.turnId,
        jobs: stuck.map((job) => ({ id: job.id, state: job.state, model: job.model })),
        keys,
        hint: `onart load ${first?.model ?? '<model>'}`,
        cancel: `onart cancel ${first?.id ?? '<job>'}`,
      },
    },
  };
}

/**
 * The answer of that wait while the queue is paused: the pause holds the job, not a missing load, so it ends exit 5 `CANCELLED` with
 * `details.reason` `paused`, as a helper call held by the pause does. The job stays queued.
 */
function heldByPause(
  submitted: SubmitResult,
  jobs: readonly Job[],
  extra: Readonly<Record<string, unknown>>,
): CliOutcome {
  return {
    exitCode: EXIT_CODES.cancelled,
    error: {
      code: ERROR_CODES.CANCELLED,
      message: `The queue is paused: the wait ends, the job stays queued (onart jobs --turn ${submitted.turnId} once the queue is resumed)`,
      details: {
        ...extra,
        reason: PAUSED_REASON,
        turnId: submitted.turnId,
        jobs: jobs.map((job) => ({ id: job.id, state: job.state })),
      },
    },
  };
}

/** The frames the ended jobs made (`done` and `cached` ones), in job order. */
const framesOf = (
  ctx: StudioContext,
  jobs: readonly Job[],
  settings: WaitSettings,
): Promise<Frame[]> =>
  Promise.all(
    jobs
      .flatMap((job) => (job.frameId === undefined ? [] : [job.frameId]))
      .map((id) =>
        withRetries(retrying(ctx, settings), () =>
          askPoll(ctx, 'frames.get', FrameSchema, (client, options) =>
            client.frames.get({ id }, options),
          ),
        ),
      ),
  );

/**
 * `onart wait <turn>`: `--wait` for a turn submitted earlier (after a timeout, or from another
 * shell): the report of `waitForTurn`, or `NOT_FOUND` (exit 1) when the studio knows no job of it.
 * @throws {CliAbort} when a studio call fails.
 */
export async function waitForTurnId(
  ctx: StudioContext,
  turnId: SubmitResult['turnId'],
  settings: WaitSettings,
): Promise<CliOutcome> {
  const known = await withRetries(retrying(ctx, settings), () =>
    turnJobs(ctx, { turnId, jobIds: [], cached: [], warnings: [] }),
  );
  if (known.length === 0) {
    return notFound(`No jobs for turn ${turnId}`, { turnId });
  }
  const jobIds = known.map((one) => one.id).reverse();
  return waitForTurn(ctx, { turnId, jobIds, cached: [], warnings: [] }, settings);
}

/**
 * `--wait`: follows the turn's jobs by polling `jobs.list` (no event stream to resume) until
 * every one ended, then fetches the frames. Exit 0 with the report when all are `done` or
 * `cached`; exit 2 when any failed (that job's code and message, the report in `details`); exit 5
 * when some were cancelled and none failed; exit 3 (`WAIT_TIMED_OUT`) after `timeoutMs`, with
 * the jobs' states in `details`; the jobs themselves keep running.
 * A poll that fails is retried with backoff; a studio that stays away ends with exit 4 and the
 * `turnId` in `details`, so `onart wait <turnId>` resumes instead of the run being repeated.
 * @throws {CliAbort} when a studio call fails (exit 4 when it went away).
 */
export async function waitForTurn(
  ctx: StudioContext,
  submitted: SubmitResult,
  settings: WaitSettings,
  extra: Readonly<Record<string, unknown>> = {},
): Promise<CliOutcome> {
  try {
    return await followTurn(ctx, submitted, settings, extra);
  } catch (error) {
    if (error instanceof CliAbort) {
      const { failure } = error;
      throw new CliAbort({
        ...failure,
        error: {
          ...failure.error,
          details: { ...failure.error.details, ...extra, turnId: submitted.turnId },
        },
      });
    }
    throw error;
  }
}

async function followTurn(
  ctx: StudioContext,
  submitted: SubmitResult,
  settings: WaitSettings,
  extra: Readonly<Record<string, unknown>>,
): Promise<CliOutcome> {
  const { jobs, end } = await pollUntilEnded(ctx, submitted, settings);
  const states = jobs.map((job) => ({ id: job.id, state: job.state }));
  if (end === 'no-load') {
    return (await queuePaused(ctx))
      ? heldByPause(submitted, jobs, extra)
      : noLoadComing(submitted, jobs, extra);
  }
  if (end === 'timeout') {
    return {
      exitCode: EXIT_CODES.waitTimedOut,
      error: {
        code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
        message: `Gave up waiting after ${String(Math.round((settings.limitMs ?? settings.timeoutMs) / 1000))} s; the jobs keep running (onart jobs --turn ${submitted.turnId})`,
        details: { ...extra, turnId: submitted.turnId, jobs: states },
      },
    };
  }
  const frames = await framesOf(ctx, jobs, settings);
  const report: TurnReport = {
    turnId: submitted.turnId,
    warnings: submitted.warnings,
    jobs,
    frames,
  };
  const failed = jobs.find((job) => job.state === 'failed');
  const cancelled = jobs.find((job) => job.state === 'cancelled');
  const broken = failed ?? cancelled;
  if (broken !== undefined) {
    const code =
      failed === undefined ? ERROR_CODES.CANCELLED : (failed.error?.code ?? ERROR_CODES.INTERNAL);
    return {
      exitCode: failed === undefined ? EXIT_CODES.cancelled : EXIT_CODES.jobFailed,
      error: {
        code,
        message: `${broken.id} ${broken.state}${broken.error === undefined ? '' : `: ${broken.error.message}`}`,
        details: { ...extra, ...report },
      },
    };
  }
  return succeed({ ...extra, ...report }, `${String(frames.length)} frame(s) ready`);
}
