import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { Ref } from 'vue';

/** How often the window's reading is refreshed while it is shown (the figures, the lane's progress), in ms. */
export const MEMORY_POLL_MS = 3000;

/**
 * The model memory (`memory.status`): every chosen part with its real place and state, the figures and the lane.
 * `models` is the panel's model (the SPA names it in each poll, so the server lists its parts; an empty list asks for the
 * studio's chosen set). The cache is patched by `memory.changed` (`app/event-cache.ts`, which writes every key of the
 * procedure); the poll only re-reads the figures. `interval` is `false` while nothing shows it (the phone's closed sheet).
 */
export function useMemoryStatus(
  interval: Ref<number | false> = computed(() => MEMORY_POLL_MS),
  models: Ref<readonly string[]> = computed(() => []),
) {
  const { orpc } = useStudioApi();
  return useQuery(
    computed(() =>
      orpc.memory.status.queryOptions({
        input: models.value.length === 0 ? {} : { models: [...models.value] },
        refetchInterval: interval.value,
      }),
    ),
  );
}
