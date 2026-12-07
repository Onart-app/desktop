import { computed } from 'vue';

import { useBackendLost } from '../../shared/api/index.ts';
import { noRoomText, splitByRoom } from './memory-fit.ts';
import { useMemoryReadingStore } from './memory-reading.ts';
import { neededKeysOf } from './memory-view.ts';
import { useMemoryActions } from './use-memory-actions.ts';

import type { ComputedRef } from 'vue';

/**
 * The way out of a wait for a model: `canLoadNeeded` is true when some part a waiting job needs is out of memory (`neededKeysOf` of
 * the memory reading), `loadNeeded` puts exactly those parts in that the memory has room for (`splitByRoom`), not the whole chosen
 * set; it does nothing while the backend is lost. `loadNeededOff` is why the way out cannot work (no part has room), null while it can. Call it in `setup`.
 */
export function useLoadNeeded(): {
  canLoadNeeded: ComputedRef<boolean>;
  loadNeededOff: ComputedRef<string | null>;
  loadNeeded: () => void;
} {
  const reading = useMemoryReadingStore();
  const actions = useMemoryActions();
  const lost = useBackendLost();
  const needed = computed(() =>
    reading.reading === undefined ? [] : neededKeysOf(reading.reading),
  );
  const fitting = computed(() =>
    reading.reading === undefined ? needed.value : splitByRoom(reading.reading, needed.value).go,
  );
  return {
    canLoadNeeded: computed(() => needed.value.length > 0),
    loadNeededOff: computed(() =>
      needed.value.length > 0 && fitting.value.length === 0 ? noRoomText() : null,
    ),
    loadNeeded: () => {
      if (!lost.value) {
        void actions.loadParts(fitting.value);
      }
    },
  };
}
