import { withEngineSampling } from '@onart/contracts';

import type { AdapterRegistry } from './ports.ts';
import type { EngineSampling, ModelAdapter } from '@onart/contracts';

/** The sampler and scheduler names an engine kind offers, or `undefined` for an engine whose list the studio does not hold. */
type EngineSamplingOf = (engine: string) => EngineSampling | undefined;

/** The adapter with its manifest widened by the engine's names, when it has any. */
const widened = (adapter: ModelAdapter, sampling: EngineSamplingOf | undefined): ModelAdapter => {
  const names = sampling?.(adapter.manifest.engine);
  return names === undefined
    ? adapter
    : { ...adapter, manifest: withEngineSampling(adapter.manifest, names) };
};

/**
 * Builds the adapter registry from a list of adapters. With `sampling`, a model of an engine that offers sampler and scheduler names
 * lists all of them after what suits it (`withEngineSampling`), so `models.list` and every check of a request read one list.
 * @throws {Error} when two adapters share an id: a wiring bug.
 */
export const makeAdapterRegistry = (
  adapters: readonly ModelAdapter[],
  sampling?: EngineSamplingOf,
): AdapterRegistry => {
  const byId = new Map<string, ModelAdapter>();
  for (const adapter of adapters) {
    if (byId.has(adapter.manifest.id)) {
      throw new Error(`two adapters have the id "${adapter.manifest.id}"`);
    }
    byId.set(adapter.manifest.id, widened(adapter, sampling));
  }
  return { get: (model) => byId.get(model), list: () => [...byId.values()] };
};

/** Whether the adapter's model runs on a provider's server (its manifest has a `remote` block). */
export const isRemoteAdapter = (adapter: ModelAdapter): boolean =>
  adapter.manifest.remote !== undefined;

/**
 * The adapter whose engine runs a procedure (an upscale, a cut-out): the frame's model when it is registered, else the first
 * local model the studio knows that is no test model (the registry's `isTestModel`), because the procedure's graph holds only its
 * own loader and the picture; a test model only when nothing else is registered. A remote model is never picked: a procedure runs
 * on the local engine whatever made the frame and never reaches a provider. `undefined` only when the studio has no local model at all.
 */
export const procedureAdapter = (
  adapters: AdapterRegistry,
  model: string | undefined,
): ModelAdapter | undefined => {
  const own = model === undefined ? undefined : adapters.get(model);
  if (own !== undefined && !isRemoteAdapter(own)) {
    return own;
  }
  const local = adapters.list().filter((adapter) => !isRemoteAdapter(adapter));
  return local.find((adapter) => adapters.isTestModel?.(adapter) !== true) ?? local[0];
};

/** The adapter a job runs on: its model's, or for a post-processing job {@link procedureAdapter}. */
export const adapterOfJob = (
  adapters: AdapterRegistry,
  record: { readonly job: { readonly model: string }; readonly postprocess?: unknown },
): ModelAdapter | undefined =>
  record.postprocess === undefined
    ? adapters.get(record.job.model)
    : procedureAdapter(adapters, record.job.model);
