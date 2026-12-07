import type { AdapterRegistry, JobRepository } from '@onart/core';
import type { Job } from '@onart/contracts';

/**
 * The working room in MiB a job asks of the queue's gate beyond its parts, or `undefined` for the default: a procedure's is its
 * helper model's (the row's `activationMb`, stored with the job at submit, so a queued job keeps it whatever is picked later), a
 * generation's is its model's (`catalog.memory.activationMb`).
 */
export const jobRoomOf =
  (
    jobs: Pick<JobRepository, 'findRecord'>,
    adapters: Pick<AdapterRegistry, 'get'>,
  ): ((job: Job) => number | undefined) =>
  (job) => {
    const { postprocess } = jobs.findRecord(job.id) ?? {};
    return postprocess === undefined
      ? adapters.get(job.model)?.manifest.catalog?.memory?.activationMb
      : postprocess.helper?.activationMb;
  };
