import { AppError } from '@onart/contracts';
import { ACTIVE_JOB_STATES } from '../domain/job-state.ts';

import type { JobFilter, JobRepository } from './ports.ts';
import type { JobTracker } from './job-tracker.ts';
import type { ErrorPayload, Job, JobId, JobState, ModelId } from '@onart/contracts';

/** What the job queries need. */
export interface JobQueryDeps {
  jobs: JobRepository;
}

/** Answers `jobs.get`. */
export type GetJob = (input: { id: JobId }) => Promise<Job>;

/** Answers `jobs.list`: filters, newest first. */
export type ListJobs = (filter: JobFilter) => Promise<Job[]>;

/**
 * Builds the `jobs.get` use case.
 * @throws {AppError} `NOT_FOUND` when no job has this id.
 */
export const makeGetJob =
  ({ jobs }: JobQueryDeps): GetJob =>
  ({ id }) =>
    Promise.try(() => {
      const job = jobs.findById(id);
      if (job === undefined) {
        throw new AppError('NOT_FOUND', `No job ${id}`, { details: { id } });
      }
      return job;
    });

/** Builds the `jobs.list` use case. */
export const makeListJobs =
  ({ jobs }: JobQueryDeps): ListJobs =>
  (filter) =>
    Promise.try(() => jobs.list(filter));

/** What `makeCancelInterruptedJobs` needs. */
export interface CancelInterruptedDeps {
  jobs: JobRepository;
  tracker: JobTracker;
  /**
   * The provider whose server runs a model, or none for a local model. A job of a remote model that a restart interrupted after
   * it began (`starting`, `running`) may have been sent and charged: it is failed `interrupted`, never cancelled and never run
   * again. Absent: no model is remote.
   */
  providerOf?: ((model: ModelId) => string | undefined) | undefined;
  /**
   * Hears a remote job the sweep failed `interrupted` after its call was accepted (the job's progress holds the provider's request id):
   * the spend record writes it as a call that may have been charged. Not called for a job that never got an id.
   */
  onInterrupted?: ((job: Job, requestId: string) => void) | undefined;
}

/** The states in which a job of a remote model may already have been sent to its provider. */
const SENT_STATES: readonly JobState[] = ['starting', 'running'];

/** The failure of a remote job a restart interrupted: the provider's id for the call is kept when the job had got one. */
export const providerInterrupted = (
  provider: string,
  requestId: string | undefined,
): ErrorPayload => ({
  code: 'PROVIDER_FAILED',
  message: 'The studio restarted during the call to the provider; it may have been charged',
  details: { provider, reason: 'interrupted', ...(requestId === undefined ? {} : { requestId }) },
});

/**
 * Builds the start-up sweep: the scheduler keeps no queue across restarts, so every
 * job a previous run left `queued`, `waiting_gpu`, `waiting_model`, `starting` or `running` is `cancelled`
 * now (and announced) — except a remote model's job that had begun, which is `failed` `interrupted` (see
 * {@link CancelInterruptedDeps.providerOf}). Returns how many it swept.
 */
export const makeCancelInterruptedJobs =
  ({ jobs, tracker, providerOf, onInterrupted }: CancelInterruptedDeps) =>
  (): number => {
    const stale = jobs.list({ states: ACTIVE_JOB_STATES });
    for (const job of stale) {
      const provider = SENT_STATES.includes(job.state) ? providerOf?.(job.model) : undefined;
      if (provider === undefined) {
        tracker.move(job.id, 'cancelled');
      } else {
        const requestId = job.progress?.requestId;
        tracker.move(job.id, 'failed', { error: providerInterrupted(provider, requestId) });
        if (requestId !== undefined) {
          onInterrupted?.(job, requestId);
        }
      }
    }
    return stale.length;
  };
