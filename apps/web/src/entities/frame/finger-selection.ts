import { computed, ref, watch } from 'vue';

import type { ComputedRef, Ref } from 'vue';
import type { Selection } from './selection.ts';

/** What `useFingerSelection` gives the frame store. */
export interface FingerSelection {
  /** A finger is building a selection: a tap adds or removes a frame, the selection bar shows from the first frame. */
  selecting: ComputedRef<boolean>;
  /** Marks the selection as built by a finger (call it once a frame is selected; an empty selection never counts). */
  startSelecting: () => void;
}

/**
 * Whether the selection was begun by a finger (a long press, or the «⋯» of a tile). It lasts until the selection is
 * empty; a mouse's selection never is one.
 */
export function useFingerSelection(selection: Ref<Selection>): FingerSelection {
  const picking = ref(false);
  watch(
    () => selection.value.ids.length,
    (count) => {
      if (count === 0) {
        picking.value = false;
      }
    },
  );
  return {
    selecting: computed(() => picking.value && selection.value.ids.length > 0),
    startSelecting: () => {
      picking.value = selection.value.ids.length > 0;
    },
  };
}
