import { assertEngineInUse } from '../../engines/index.ts';

import type { EngineRegistry } from '../../engines/index.ts';
import type { Scheduler } from './scheduler.ts';
import type { EngineKind } from '@onart/contracts';

/** What `makeStartEngines` needs. */
export interface StartEnginesDeps {
  registry: Pick<EngineRegistry, 'all'>;
  scheduler: Pick<Scheduler, 'startEngines'>;
}

/** Answers `system.startEngine`: the engine kinds that run now. */
export type StartEngines = () => Promise<readonly EngineKind[]>;

/**
 * Builds the `system.startEngine` use case: the GPU engines come up on the lane with no job and no model.
 * @throws {AppError} `ENGINE_UNAVAILABLE` for an engine taken out of use (an install is rewriting it), with nothing started: the
 * caller asked for it, so it is not skipped; what `Scheduler.startEngines` throws.
 */
export const makeStartEngines =
  ({ registry, scheduler }: StartEnginesDeps): StartEngines =>
  () =>
    Promise.try(() => {
      const entries = registry.all().filter((entry) => entry.usesGpu);
      for (const entry of entries) {
        assertEngineInUse(entry, { kind: entry.engine.kind });
      }
      return scheduler.startEngines(entries);
    });
