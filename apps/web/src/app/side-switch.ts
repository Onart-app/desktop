import { watch } from 'vue';

import { shownSide } from '../shared/lib/index.ts';

import type { StudioQueries } from '../shared/api/index.ts';
import type { QueryClient } from '@tanstack/vue-query';

/**
 * A window that changes side reads again what the studio answers by side: the queue (`queue.status`, `system.status`'s queue),
 * the jobs and the memory. They are reset, not just refreshed, so for a moment they hold nothing rather than the other side's rows;
 * the event stream re-subscribes by itself (`startEventStream`). What the side being left did meanwhile (frames, projects) came to it as
 * no event, and a resume by id cannot bring it (the newest id seen is past it), so every other query is marked stale too and the ones on
 * screen read again. Returns the function that stops it.
 */
export function rereadOnSideSwitch(queryClient: QueryClient, orpc: StudioQueries): () => void {
  return watch(
    shownSide,
    () => {
      void queryClient.invalidateQueries();
      for (const queryKey of [
        orpc.queue.status.key(),
        orpc.system.status.key(),
        orpc.jobs.key(),
        orpc.memory.status.key(),
      ]) {
        void queryClient.resetQueries({ queryKey });
      }
    },
    { flush: 'sync' },
  );
}
