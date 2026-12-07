import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { readinessOf, useEnvironment } from '../../entities/environment/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { modelInUse } from './composer.ts';
import { useDraftStore } from './draft-store.ts';

import type { Readiness } from '../../entities/environment/index.ts';
import type { ModelInfo } from '@onart/contracts';
import type { ComputedRef } from 'vue';

/**
 * Whether a frame can be generated now and, if not, the first thing missing (`readinessOf` of `entities/environment`), for the model
 * `info` of the panel (`models` is its list). The chosen model's files count once something has loaded the listing («Моделі», a refusal):
 * this fetches nothing itself, so opening the studio reads no model root; once the listing is in the cache it follows the events that end a
 * download (a disabled query is not fetched again by an invalidation, so a model installed from the refusal's offer would read as missing).
 */
export function useReadiness(source: {
  models: ComputedRef<readonly ModelInfo[] | undefined>;
  info: ComputedRef<ModelInfo | undefined>;
}): ComputedRef<Readiness> {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const environment = useEnvironment();
  const options = orpc.models.files.queryOptions();
  const loaded = ref(
    queryClient.getQueryData(orpc.models.files.key({ type: 'query' })) !== undefined,
  );
  const listing = useQuery({
    ...options,
    enabled: loaded,
    // a listing found in the cache is read as it stands; only an event that changes the files fetches it again
    refetchOnMount: false,
  });
  watch(
    () => listing.data.value !== undefined,
    (has) => {
      loaded.value = has;
    },
  );
  return computed(() =>
    readinessOf({
      environment: environment.data.value,
      models: source.models.value,
      model: source.info.value,
      files: listing.data.value?.find((target) => target.id === source.info.value?.id),
    }),
  );
}

/** {@link useReadiness} for a screen that is not the panel (the gallery): the model is read as the panel reads it, from the draft and `models.list`. */
export function useReadinessHere(): {
  readiness: ComputedRef<Readiness>;
  /** The model the panel would generate with. */
  model: ComputedRef<ModelInfo | undefined>;
} {
  const { orpc } = useStudioApi();
  const draft = useDraftStore();
  const query = useQuery(orpc.models.list.queryOptions());
  const models = computed(() => query.data.value);
  const model = computed(() => modelInUse(models.value, draft.modelId));
  return { readiness: useReadiness({ models, info: model }), model };
}
