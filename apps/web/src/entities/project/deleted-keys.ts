import type { StudioQueries } from '../../shared/api/index.ts';
import type { QueryKey } from '@tanstack/vue-query';

/**
 * The queries a deleted project makes stale (the one owner of the list): it takes its frames, turns, picks and jobs with it, and the
 * counts and «Кошик» recount. Its threads are not asked again: the page's `threads.ensure` of it would refetch before the list drops
 * the project, and answer `NOT_FOUND`. `project.deleted` (`app/event-cache.ts`) and the delete's own answer (`useDeleteProject`) both read it.
 */
export function projectDeletedKeys(orpc: StudioQueries): readonly QueryKey[] {
  return [
    orpc.projects.key(),
    orpc.frames.key(),
    orpc.turns.key(),
    orpc.picks.key(),
    orpc.jobs.key(),
  ];
}
