import { onBeforeUnmount, onMounted, ref } from 'vue';

import type { Ref } from 'vue';

/**
 * The «last refusal» of a settings section's button (the hubs' downloads, the «Моделі» queue): a ref that holds what the studio refused as
 * the section shows it (a fact line, or its parts) and clears itself when the tab or the window comes back to the user (`visibilitychange`
 * to visible, `focus`) — a refusal is a fact about the moment of the press («вільно 9,3GB»), and coming back is usually from fixing it.
 * The caller sets it on a refusal and clears it on the next press. Call it in `setup`.
 */
export function useStaleRefusal<T>(): Ref<T | null> {
  const refusal = ref<T | null>(null) as Ref<T | null>;
  const clear = (): void => {
    if (!document.hidden) {
      refusal.value = null;
    }
  };
  onMounted(() => {
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('focus', clear);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', clear);
    window.removeEventListener('focus', clear);
  });
  return refusal;
}
