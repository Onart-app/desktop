import { describeModel, markDefaultModel } from '../domain/model-info.ts';

import type { AdapterRegistry } from './ports.ts';
import type { Manifest, ModelId, ModelInfo } from '@onart/contracts';

/** The place of a model in the list: its catalog rank, or after every ranked one. */
const rankOf = (manifest: Manifest): number => manifest.catalog?.rank ?? Number.POSITIVE_INFINITY;

/** `models.list`: every registered model as the UI draws it, by `catalog.rank` (a model with none after the ranked, in registry order), one of them marked `default`. */
export type ListModels = () => ModelInfo[];

/** What {@link makeListModels} needs. */
export interface ListModelsDeps {
  adapters: AdapterRegistry;
  /** The model of the user's latest job (a job he started himself, whatever its state); none while he has made none. */
  latestUserModel?: () => ModelId | undefined;
  /** A model that only tests use (the stub): never the default while another is listed. The wiring knows which. */
  isTestModel?: (model: ModelInfo) => boolean;
}

/**
 * Builds the model list from the adapter registry (the manifests are its only source), the first-ranked model first, and marks the default model
 * (`markDefaultModel`: the user's latest job's model, else the first model that is not a test model).
 */
export const makeListModels =
  ({ adapters, latestUserModel, isTestModel }: ListModelsDeps): ListModels =>
  () =>
    markDefaultModel(
      [...adapters.list()]
        .sort((a, b) => rankOf(a.manifest) - rankOf(b.manifest))
        .map((adapter) => describeModel(adapter.manifest)),
      latestUserModel?.(),
      isTestModel,
    );
