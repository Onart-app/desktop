import { AppError, TERMINAL_JOB_STATES } from '@onart/contracts';

import { canMoveJob } from '../domain/job-state.ts';

import type { JobRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  ErrorPayload,
  FrameId,
  Job,
  JobId,
  JobProgress,
  JobState,
  JobWaitingFor,
} from '@onart/contracts';

/** What a move may set beside the new state. */
interface JobMoveExtra {
  readonly error?: ErrorPayload;
  readonly frameId?: FrameId;
  /** What a `waiting_gpu` or `waiting_model` job waits for; ignored in any other state. */
  readonly waitingFor?: JobWaitingFor;
  /**
   * A pause took the job back from `starting` or `running` to `queued`: the attempt it began is not counted and the run's
   * start time is dropped, as if it had not started.
   */
  readonly undoAttempt?: boolean;
}

/** Changes a job and tells the world: every change is stored and published as `job.updated`. */
export interface JobTracker {
  /**
   * Moves a job to `state`: `starting` counts an attempt and stamps `startedAt`, a terminal
   * state stamps `finishedAt`; any move drops the progress of the step before; `undoAttempt` gives the attempt back. The other
   * states (`waiting_gpu`, `running`, `queued` again for a retry) only change the state.
   * @throws {AppError} `NOT_FOUND` for an unknown job, `CONFLICT` for a move the state machine forbids.
   */
  readonly move: (id: JobId, state: JobState, extra?: JobMoveExtra) => Job;
  /** Records where the engine stands; the job keeps its state. */
  readonly report: (id: JobId, progress: JobProgress) => Job;
  /**
   * Replaces what a waiting job waits for without changing its state; `undefined` clears it. Stored and
   * published only when it differs; a job in another state is left alone.
   */
  readonly waitFor: (id: JobId, waitingFor: JobWaitingFor | undefined) => Job;
}

/** What `makeJobTracker` needs. */
export interface JobTrackerDeps {
  jobs: JobRepository;
  bus: EventBus;
  clock: Clock;
}

const load = (jobs: JobRepository, id: JobId): Job => {
  const job = jobs.findById(id);
  if (job === undefined) {
    throw new AppError('NOT_FOUND', `No job ${id}`, { details: { id } });
  }
  return job;
};

/** The states a job waits in, where `waitingFor` says what for. */
const WAITING_STATES: readonly JobState[] = ['waiting_gpu', 'waiting_model'];

/** `job` without the keys named, for the fields a move clears. */
const without = (job: Job, ...keys: (keyof Job)[]): Job =>
  Object.fromEntries(
    Object.entries(job).filter(([key]) => !keys.includes(key as keyof Job)),
  ) as Job;

/**
 * Builds the job tracker: the one place a job's state changes, so the
 * database row and the `job.updated` event cannot disagree.
 */
export const makeJobTracker = ({ jobs, bus, clock }: JobTrackerDeps): JobTracker => {
  const save = (job: Job): Job => {
    jobs.update(job);
    bus.publish({ type: 'job.updated', data: job });
    return job;
  };
  return {
    move: (id, state, extra = {}) => {
      const job = load(jobs, id);
      if (!canMoveJob(job.state, state)) {
        throw new AppError('CONFLICT', `Job ${id} cannot go from ${job.state} to ${state}`, {
          details: { id, from: job.state, to: state },
        });
      }
      const now = clock.now().toISOString();
      const moved: Job = {
        ...without(job, 'progress', 'waitingFor'),
        state,
        ...(WAITING_STATES.includes(state) && extra.waitingFor !== undefined
          ? { waitingFor: extra.waitingFor }
          : {}),
      };
      if (state === 'starting') {
        return save({ ...moved, attempts: job.attempts + 1, startedAt: now });
      }
      if (extra.undoAttempt === true && state === 'queued') {
        return save({ ...without(moved, 'startedAt'), attempts: Math.max(0, job.attempts - 1) });
      }
      if (!TERMINAL_JOB_STATES.includes(state)) {
        return save(moved); // running, waiting_gpu, waiting_model, or back to queued for a retry
      }
      return save({
        ...moved,
        finishedAt: now,
        ...(extra.error === undefined ? {} : { error: extra.error }),
        ...(extra.frameId === undefined ? {} : { frameId: extra.frameId }),
      });
    },
    report: (id, progress) => save({ ...load(jobs, id), progress }),
    waitFor: (id, waitingFor) => {
      const job = load(jobs, id);
      if (!WAITING_STATES.includes(job.state)) {
        return job;
      }
      const next = without(job, 'waitingFor');
      const same = JSON.stringify(job.waitingFor) === JSON.stringify(waitingFor);
      if (same) {
        return job;
      }
      return save(waitingFor === undefined ? next : { ...next, waitingFor });
    },
  };
};
