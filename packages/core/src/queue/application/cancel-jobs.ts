import { AppError, TERMINAL_JOB_STATES } from '@onart/contracts';

import type { Scheduler } from './scheduler.ts';
import type { JobRepository } from './ports.ts';
import type { JobId, TurnId } from '@onart/contracts';

/** What `makeCancelJobs` needs. */
export interface CancelJobsDeps {
  jobs: Pick<JobRepository, 'findById' | 'list'>;
  scheduler: Pick<Scheduler, 'cancel'>;
}

/** Answers `jobs.cancel`: one job by id, or every job of a turn. */
export type CancelJobs = (
  input: { id: JobId } | { turnId: TurnId },
) => Promise<{ cancelled: JobId[] }>;

/**
 * Builds the `jobs.cancel` use case: a waiting job is removed, a running one is
 * interrupted by its engine, a whole turn cancels all its jobs. Finished jobs are left alone, so
 * the answer lists only the jobs this call stopped (it may be empty).
 * @throws {AppError} `NOT_FOUND` for an unknown job id.
 */
export const makeCancelJobs =
  ({ jobs, scheduler }: CancelJobsDeps): CancelJobs =>
  (input) =>
    Promise.try(() => {
      let targets: JobId[];
      if ('id' in input) {
        const job = jobs.findById(input.id);
        if (job === undefined) {
          throw new AppError('NOT_FOUND', `No job ${input.id}`, { details: { id: input.id } });
        }
        targets = [job.id];
      } else {
        targets = jobs.list({ turnId: input.turnId }).map((job) => job.id);
      }
      const live = targets.filter((id) => {
        const state = jobs.findById(id)?.state;
        return state !== undefined && !TERMINAL_JOB_STATES.includes(state);
      });
      return { cancelled: live.filter((id) => scheduler.cancel(id)) };
    });
