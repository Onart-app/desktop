import { watch } from 'vue';

/** How long after a state change a press is taken for the tail of the gesture that changed it (ms): a double-click is over by then, a considered click is not. */
const SETTLE_MS = 400;

/**
 * Stamps every change of `source` and answers whether the thing has settled since. A control whose press changes what stands under
 * the pointer (a download icon turning into ×, «Встановити» into «Зупинити») asks `settled()` before it acts, so the second click of one
 * double-click cannot undo the first. The stamp is taken synchronously with the change, before the next state is drawn.
 */
export function useSettle(source: () => unknown): { readonly settled: () => boolean } {
  let changedAt = Number.NEGATIVE_INFINITY;
  watch(
    source,
    () => {
      changedAt = Date.now();
    },
    { flush: 'sync' },
  );
  return { settled: () => Date.now() - changedAt >= SETTLE_MS };
}
