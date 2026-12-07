import { computed } from 'vue';

import { useAgentCalls } from '../../entities/agent/index.ts';

/** The call log's rows (all loaded pages, newest first), whether older ones remain and the action that brings the next page (called when the end of the list is in view). */
export function useLog() {
  const pages = useAgentCalls();
  return {
    calls: computed(() => pages.data.value?.pages.flatMap((page) => page.calls) ?? []),
    more: computed(() => pages.hasNextPage.value),
    loading: computed(() => pages.isFetchingNextPage.value),
    loadMore: (): void => {
      if (!pages.isFetchingNextPage.value) {
        void pages.fetchNextPage();
      }
    },
  };
}
