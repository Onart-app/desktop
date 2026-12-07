import { AppError, SKIP_REFUSAL } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { JobRepository } from './ports.ts';
import type { Engine } from '../../engines/index.ts';
import type { JobId, SkipRefusalReason, SkipResult } from '@onart/contracts';

/** What `makeSkipJob` needs. */
export interface SkipJobDeps {
  jobs: Pick<JobRepository, 'findById'>;
  /** The engine a job runs on, or `undefined` when none is set up for it (the wiring knows the adapters). */
  engineOf: (id: JobId) => Pick<Engine, 'skip'> | undefined;
}

/** Answers `jobs.skip`: the steps the frame will be made with, of the steps asked. */
export type SkipJob = (input: { id: JobId }) => Promise<SkipResult>;

/** The words of each refusal, in plain English; a person reads the reason's own words, never these. */
const SKIP_REFUSAL_TEXT: Readonly<Record<SkipRefusalReason, string>> = {
  [SKIP_REFUSAL.notRunning]: 'The job is not running in the engine',
  [SKIP_REFUSAL.notSampling]: 'The job is not sampling now, or its graph cannot stop early',
  [SKIP_REFUSAL.tooEarly]: 'No step of the job has finished yet',
  [SKIP_REFUSAL.lastStep]: 'The step in flight is the last one',
};

/** The `CONFLICT` a refused skip carries: one `details.reason` of `SKIP_REFUSAL`. */
export const skipRefusal = (reason: SkipRefusalReason): AppError =>
  conflictRefusal(reason, SKIP_REFUSAL_TEXT[reason]);

/**
 * Builds the `jobs.skip` use case: the job must be `running` (not `starting`) and its engine must honour the skip; the engine
 * ends its sampler at the end of the step in flight and the job goes on to `done` with its frame. It never touches the job's
 * abort or its ending, so a skip is no cancel.
 * @throws {AppError} `NOT_FOUND` for an unknown job; `CONFLICT` with a `SKIP_REFUSAL` reason when the job is not running, its
 * engine cannot stop a sampler (`skip-not-sampling`), or the engine refuses.
 */
export const makeSkipJob =
  ({ jobs, engineOf }: SkipJobDeps): SkipJob =>
  (input) =>
    Promise.try(() => {
      const job = jobs.findById(input.id);
      if (job === undefined) {
        throw new AppError('NOT_FOUND', `No job ${input.id}`, { details: { id: input.id } });
      }
      if (job.state !== 'running') {
        throw skipRefusal(SKIP_REFUSAL.notRunning);
      }
      const engine = engineOf(job.id);
      if (engine?.skip === undefined) {
        throw skipRefusal(SKIP_REFUSAL.notSampling);
      }
      return engine.skip(job.id);
    });
