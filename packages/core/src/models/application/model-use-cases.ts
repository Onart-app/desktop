import { modelTargets } from '../domain/targets.ts';

import type { Manifest } from '@onart/contracts';
import type { ChosenVariants, PostProcessModelSource } from '../domain/targets.ts';
import type { ModelCatalog, ModelTargetStatus } from './model-catalog.ts';

/** Answers the model-file listing: every model's and post-processing model's files with their state. */
export type GetModelFiles = () => Promise<ModelTargetStatus[]>;

/**
 * Builds the use case behind the later `environment` / models procedure.
 * `manifests`, `postprocess` and `chosen` (the user's `models.variants`; none = every default) are asked on
 * every call, so a hot-swapped adapter or a changed choice shows at once.
 */
export const makeGetModelFiles =
  (deps: {
    catalog: ModelCatalog;
    manifests: () => readonly Manifest[];
    postprocess: () => readonly PostProcessModelSource[];
    chosen?: () => ChosenVariants;
  }): GetModelFiles =>
  () =>
    deps.catalog.check(modelTargets(deps.manifests(), deps.postprocess(), deps.chosen?.()));
