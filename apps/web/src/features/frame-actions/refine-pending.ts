import { useQueryClient } from '@tanstack/vue-query';
import { reactive } from 'vue';

import { useActiveJobs } from '../../entities/frame/index.ts';

import type { FrameId, JobId } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/** Per studio: the jobs each frame's refine queued, and the frames whose submit is still on its way (reactive, so a view follows them). */
export interface Refining {
  jobs: Map<FrameId, JobId[]>;
  inFlight: Set<FrameId>;
}
const refining = new WeakMap<QueryClient, Refining>();

/**
 * The refines of this studio: what `useRefine` records and what the doors of «Деталізувати» read. `isPending(id)` says whether a refine
 * of the frame is being submitted or one of its jobs still waits or runs. Call it in `setup`.
 */
export function useRefining(): { state: Refining; isPending: (id: FrameId) => boolean } {
  const queryClient = useQueryClient();
  const active = useActiveJobs();
  const state: Refining =
    refining.get(queryClient) ?? reactive({ jobs: new Map(), inFlight: new Set() });
  refining.set(queryClient, state);
  return {
    state,
    isPending: (id) => {
      if (state.inFlight.has(id)) {
        return true;
      }
      const mine = state.jobs.get(id) ?? [];
      return (active.data.value ?? []).some((job) => mine.includes(job.id));
    },
  };
}
