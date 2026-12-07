import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { engineMissing } from '../../shared/lib/index.ts';
import { useEnvironment } from './queries.ts';
import { noEngine, readinessOf } from './readiness.ts';

/**
 * Whether a job of the model `modelOf` names (none: the registry's first model, as the studio picks it for an imported picture) would run on
 * ComfyUI while it is not installed, where the studio queues it on a stand-in and the job fails on its tile. The reading is the frame's or
 * the request's model, not the panel's. `modelOf` and the model list are read only while the engine is absent. Call it in `setup`.
 */
export function useEngineMissingFor(): (
  modelOf: () => string | undefined | Promise<string | undefined>,
) => Promise<boolean> {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const environment = useEnvironment();
  return async (modelOf) => {
    if (!engineMissing(environment.data.value)) {
      return false;
    }
    const modelId = await modelOf();
    const models = await queryClient.query(orpc.models.list.queryOptions());
    const model = modelId === undefined ? models[0] : models.find((one) => one.id === modelId);
    return noEngine(readinessOf({ environment: environment.data.value, models, model }));
  };
}
