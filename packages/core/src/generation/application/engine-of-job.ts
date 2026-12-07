import { adapterOfJob } from './adapter-registry.ts';

import type { AdapterRegistry } from './ports.ts';
import type { Engine, EngineRegistry } from '../../engines/index.ts';
import type { JobRepository } from '../../queue/index.ts';
import type { JobId } from '@onart/contracts';

/** What `makeEngineOfJob` reads. */
export interface EngineOfJobDeps {
  jobs: Pick<JobRepository, 'findRecord'>;
  adapters: AdapterRegistry;
  engines: EngineRegistry;
}

/**
 * The engine a stored job runs on (its model's adapter names the kind; a post-processing job takes the procedure's adapter),
 * or `undefined` when the job, its adapter or its engine is unknown. `jobs.skip` asks it to reach the running job's engine.
 */
export const makeEngineOfJob =
  ({ jobs, adapters, engines }: EngineOfJobDeps): ((id: JobId) => Engine | undefined) =>
  (id) => {
    const record = jobs.findRecord(id);
    const kind = record === undefined ? undefined : adapterOfJob(adapters, record)?.manifest.engine;
    return kind === undefined ? undefined : engines.get(kind)?.engine;
  };
