import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { tooltipDelay } from '../../shared/ui/index.ts';
import { cachedFrame } from './cache.ts';
import { useFrameStore } from './frame-store.ts';

import type { Frame, FrameId } from '@onart/contracts';

/**
 * The frame under the pointer or with keyboard focus (`useFrameStore().hovered`, `:focus-visible`), whole, for the hint of its tile: the one the
 * gallery's cached lists hold, else `frames.get` cached (the viewer's own query, so the viewer opening it later costs
 * nothing). The question goes out only once the pointer has stayed for the tooltip's delay on one tile, the moment its hint
 * arms: a pointer sweeping across tiles asks for none, and a frame a list already holds is never asked for. Undefined while
 * the pointer is on no frame or the answer is on its way. Call it in `setup`.
 */
export function useHoveredFrame() {
  const store = useFrameStore();
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  // the tile the pointer has settled on
  const settled = ref<FrameId | null>(null);
  watch(
    () => store.hovered,
    (id, _before, onCleanup) => {
      settled.value = null;
      if (id !== null) {
        const timer = setTimeout(() => {
          settled.value = id;
        }, tooltipDelay());
        onCleanup(() => {
          clearTimeout(timer);
        });
      }
    },
    { immediate: true },
  );
  const held = computed(() =>
    store.hovered === null ? undefined : cachedFrame(queryClient, orpc, store.hovered),
  );
  const fetched = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() =>
        settled.value === null || held.value !== undefined ? skipToken : { id: settled.value },
      ),
      staleTime: Infinity,
    }),
  );
  return computed<Frame | undefined>(() => {
    const frame = held.value ?? fetched.data.value;
    return frame?.id === store.hovered ? frame : undefined;
  });
}
