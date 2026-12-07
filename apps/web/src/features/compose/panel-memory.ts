import { useQuery } from '@tanstack/vue-query';
import { computed, watch } from 'vue';

import { useMemoryReadingStore, useMemoryStatus } from '../../entities/memory/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useDraftStore } from './draft-store.ts';

import type { ComputedRef, Ref } from 'vue';

/**
 * The models a `memory.status` poll of the panel names: the draft's model, so the server lists its parts. A draft model that
 * `models.list` no longer has (its files were deleted) is not named, so its parts are not listed; a part of it still held in
 * memory stays listed, since the studio reports what it holds whoever asks. The one reader of that rule: every poll of the
 * panel's model takes its names from here.
 */
export function usePanelMemoryModels(): ComputedRef<readonly string[]> {
  const { orpc } = useStudioApi();
  const draft = useDraftStore();
  const list = useQuery(orpc.models.list.queryOptions());
  return computed(() => {
    const id = draft.modelId;
    const gone = list.data.value !== undefined && !list.data.value.some((model) => model.id === id);
    return id === null || gone ? [] : [id];
  });
}

/**
 * The model memory read for the panel's model: the SPA names the model the params panel has chosen in each `memory.status`
 * poll, so the server lists its parts and the window shows them «не в памʼяті» before any load. The pill and the
 * window share this query (one key for the same panel model). `data` is the reading with the PC's figures kept where the studio
 * left them out (a stale probe, an event with no load percent: `useMemoryReadingStore`), and `figures` says when a fresh one came.
 * The models it names are {@link usePanelMemoryModels}.
 */
export function usePanelMemory(interval?: Ref<number | false>) {
  const query = useMemoryStatus(interval, usePanelMemoryModels());
  const store = useMemoryReadingStore();
  watch(
    () => query.data.value,
    (next) => {
      store.take(next);
    },
    { immediate: true, flush: 'sync' },
  );
  return {
    ...query,
    data: computed(() => store.reading),
    figures: computed(() => store.figures),
  };
}
