import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { CollectionId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * The collections of every workspace in the order they were made, each with its count of active frames; kept
 * live by `collection.changed`, which every put, take, rename and delete sends. A view takes one workspace's with `collectionsOf`.
 */
export function useCollections() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.collections.list.queryOptions({ input: {} }));
}

/** The collection `id` names, or undefined while the list loads or when it is gone. */
export function useCollection(id: MaybeRefOrGetter<CollectionId | null>) {
  const all = useCollections();
  return computed(() => {
    const wanted = toValue(id);
    return wanted === null ? undefined : all.data.value?.find((one) => one.id === wanted);
  });
}
