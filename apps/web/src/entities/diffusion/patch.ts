import type { StudioQueries } from '../../shared/api/index.ts';
import type { QueryClient, QueryKey } from '@tanstack/vue-query';

/**
 * The queries that hold the «Моделі зображень» catalog: the loaded pages of the list, the filter counts and every card; and `models.list`, the panel's
 * models, whose offer depends on the files on disk (a finished download or a delete changes it).
 */
export const diffusionKeys = (orpc: StudioQueries): readonly QueryKey[] => [
  orpc.models.catalog.key(),
  orpc.models.catalogFacets.key(),
  orpc.models.detail.key(),
  orpc.models.list.key(),
];

/**
 * Reads the «Моделі зображень» catalog again. The studio keeps no event for the catalog (it is local data), so `app/event-cache.ts` calls
 * this when a model file's download ends (a row's `installed`, `missingBytes` and the fit of its variants change) and lists `diffusionKeys` among
 * what `settings.changed` makes stale (a variant pick moves the chosen set, a parameter moves the card's values). An infinite list refetches just the
 * pages already loaded. Progress is not patched here: the file listing's overlay carries it.
 */
export function refetchDiffusion(queryClient: QueryClient, orpc: StudioQueries): void {
  for (const queryKey of diffusionKeys(orpc)) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
