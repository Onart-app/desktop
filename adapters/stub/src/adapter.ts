import { engineJobOf } from '@onart/contracts';

import { buildPayload } from './payload.ts';
import { manifest } from './manifest.ts';

import type { EngineJob, ModelAdapter, ResolvedJob } from '@onart/contracts';

/**
 * The stub adapter: a no-GPU model of another engine type
 * (`stub`) with modes of its own, so the studio proves a second engine plugs in without a
 * core change. `buildJob` is pure and returns a `stub/1` payload for infra's StubEngine.
 */
export const stubAdapter: ModelAdapter = {
  manifest,
  buildJob(job: ResolvedJob): EngineJob {
    return engineJobOf(job, manifest.engine, buildPayload(job, manifest));
  },
};
