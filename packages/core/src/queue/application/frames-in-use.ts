import { jobReads } from '@onart/contracts';
import { ACTIVE_JOB_STATES } from '../domain/job-state.ts';

import type { JobRepository } from './ports.ts';
import type { FrameId } from '@onart/contracts';

/** Which of the frames a queued, waiting (for the GPU or for its model) or running job reads. */
export type FramesInUse = (ids: readonly FrameId[]) => FrameId[];

/**
 * Builds the check a move between projects asks first: the frames among `ids` that some job in a state
 * that has not ended (`queued`, `waiting_gpu`, `waiting_model`, `starting`, `running`) reads — as a ref, an init image or a mask of its
 * resolved parameters, or as the source frame of a post-processing job (`jobReads`, the list `Job.reads` shows the window). A move
 * pulls the file from under such a job, so it is refused. Answers in the order of `ids`, each once.
 */
export const makeFramesInUse =
  ({ jobs }: { jobs: Pick<JobRepository, 'list' | 'findRecord'> }): FramesInUse =>
  (ids) => {
    const wanted = new Set<string>(ids);
    const read = new Set<string>();
    for (const job of jobs.list({ states: ACTIVE_JOB_STATES })) {
      const record = jobs.findRecord(job.id);
      if (record === undefined) {
        continue;
      }
      for (const id of jobReads(record.resolved, record.postprocess?.source)) {
        if (wanted.has(id)) {
          read.add(id);
        }
      }
    }
    return ids.filter((id, index) => read.has(id) && ids.indexOf(id) === index);
  };
