import { applyModelParams } from '@onart/contracts';

import { STUB_ENGINE } from './adapters.ts';

import type { ModelAdapter, ModelParams } from '@onart/contracts';
import type { AdapterRegistry } from '@onart/core';

/**
 * The registry every consumer of a manifest reads: `get` and `list` answer the adapters with the user's
 * `models.params` laid over their manifests (`applyModelParams`), read at EACH call, so `models.list`, a submit's defaults and a
 * warm-up all agree and a `settings.set` acts on the next one. `buildJob` is the adapter's own. With no params a model is
 * returned as it is (the same object: the overlay is the identity, so Qwen's graph and manifest do not change). The catalog and
 * the settings judge against the plain registry, whose manifests carry the recommended values. It also tells the test models (the
 * stub's), which no procedure runs on while another local model is registered (`procedureAdapter`).
 */
export const effectiveRegistry = (
  adapters: AdapterRegistry,
  params: () => Readonly<Partial<Record<string, ModelParams>>>,
): AdapterRegistry => {
  const effective = (adapter: ModelAdapter): ModelAdapter => {
    const manifest = applyModelParams(adapter.manifest, params()[adapter.manifest.id]);
    return manifest === adapter.manifest ? adapter : { ...adapter, manifest };
  };
  return {
    get: (model) => {
      const adapter = adapters.get(model);
      return adapter === undefined ? undefined : effective(adapter);
    },
    list: () => adapters.list().map(effective),
    isTestModel: (adapter) => adapter.manifest.engine === STUB_ENGINE,
  };
};
