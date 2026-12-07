import { ACTIVE_JOB_STATES } from '../domain/job-state.ts';

import type { JobRepository } from './ports.ts';

/** What the queued and running jobs load, as the jobs' records say. */
export interface JobNeeds {
  /** The sha256 of every model file and LoRA a job loads. */
  readonly shas: ReadonlySet<string>;
  /** The catalog names of the LoRAs a job names (a file not hashed yet still matches by name). */
  readonly loraNames: ReadonlySet<string>;
  /** The post-processing models (by kind) a job runs. */
  readonly postprocess: ReadonlySet<string>;
  /** The image models (by id) the generation jobs run: the engine picks their preview decoder by the model's latent format, no job names one. */
  readonly models: ReadonlySet<string>;
}

/**
 * What a job that has not finished loads: the model files and LoRAs of its resolved parameters by hash, its LoRAs by
 * name, the post-processing model it runs by kind and the image model a generation runs. A delete refuses while a file it would take is among them.
 */
export function jobsNeed(jobs: Pick<JobRepository, 'list' | 'findRecord'>): JobNeeds {
  const shas = new Set<string>();
  const loraNames = new Set<string>();
  const postprocess = new Set<string>();
  const models = new Set<string>();
  for (const job of jobs.list({ states: ACTIVE_JOB_STATES })) {
    const record = jobs.findRecord(job.id);
    if (record === undefined) {
      continue;
    }
    for (const file of Object.values(record.resolved.files ?? {})) {
      shas.add(file.sha256);
    }
    for (const lora of record.resolved.loras) {
      shas.add(lora.sha256);
      loraNames.add(lora.name);
    }
    if (record.postprocess !== undefined) {
      postprocess.add(record.postprocess.kind);
    } else {
      models.add(record.resolved.model);
    }
  }
  return { shas, loraNames, postprocess, models };
}
