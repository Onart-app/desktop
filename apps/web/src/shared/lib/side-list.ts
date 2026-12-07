import { computed, shallowRef } from 'vue';

import { shownSide } from './side.ts';

import type { Side } from '@onart/contracts';

/**
 * A list of rows that each belong to a side: `all` is every row, `rows` the shown side's, and `clear` and `dropSession` take away the shown
 * side's rows and the anonymous session's. The finished jobs and the notifications keep their rows this way, so no side's rows ever list on the other.
 */
export function useSideList<T extends { readonly side: Side }>() {
  const all = shallowRef<readonly T[]>([]);
  const rows = computed(() => all.value.filter((row) => row.side === shownSide.value));
  return {
    all,
    rows,
    clear: (): void => {
      all.value = all.value.filter((row) => row.side !== shownSide.value);
    },
    dropSession: (): void => {
      all.value = all.value.filter((row) => row.side !== 'session');
    },
  };
}
