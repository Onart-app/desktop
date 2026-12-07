import { watch } from 'vue';

import type { useFrameStore } from '../../entities/frame/index.ts';
import type { Router, RouteLocationNormalizedLoaded } from 'vue-router';

/** The route's query key that marks a finger-built selection (`?select=1`, a history entry of its own). */
const SELECT_QUERY = 'select';

/**
 * Makes the system Back clear a finger-built selection first: when the selection begins (`store.selecting`)
 * the route gets one pushed history entry (`?select=1`); Back pops it and the selection is cleared, and the selection
 * ending by itself (✕, the last frame untapped) pops the entry again, so Back afterwards leaves the project as it did. A
 * selection that ends under an open preview only drops the key (the entry below the preview stays reachable by Back).
 * A reloaded link that carries the key loses it.
 */
export function useSelectionBack(
  router: Router,
  route: RouteLocationNormalizedLoaded,
  store: ReturnType<typeof useFrameStore>,
): void {
  let pushed = false;
  const without = () =>
    Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== SELECT_QUERY));

  if (route.query[SELECT_QUERY] !== undefined) {
    void router.replace({ query: without() });
  }

  watch(
    () => store.selecting,
    (on) => {
      const marked = route.query[SELECT_QUERY] === '1';
      if (on && !marked) {
        pushed = true;
        void router.push({ query: { ...route.query, [SELECT_QUERY]: '1' } });
      } else if (!on && marked) {
        if (pushed && route.query.frame === undefined) {
          pushed = false;
          router.back();
        } else {
          void router.replace({ query: without() });
        }
      }
    },
  );

  watch(
    () => route.query[SELECT_QUERY],
    (value) => {
      if (value !== '1') {
        pushed = false;
        store.clear();
      }
    },
  );
}
