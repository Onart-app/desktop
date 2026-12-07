import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeModelsStudio } from '../../testing/models-studio.ts';
import { refetchDiffusion } from './patch.ts';

function setup() {
  const studio = fakeModelsStudio();
  const orpc = createStudioQueries(studio.gallery.studio.client);
  const queryClient = new QueryClient();
  return { orpc, queryClient };
}

describe('refetchDiffusion', () => {
  it('makes the loaded pages of the list, the counts and every card stale, and nothing else', () => {
    const { orpc, queryClient } = setup();
    const page = orpc.models.catalog.key({ type: 'infinite', input: { sort: 'popular' } as never });
    const facets = orpc.models.catalogFacets.key({ type: 'query', input: { filters: {} } });
    const card = orpc.models.detail.key({ type: 'query', input: { id: 'flux-schnell' } });
    const files = orpc.models.files.key({ type: 'query' });
    for (const key of [page, facets, card, files]) {
      queryClient.setQueryData(key, {});
    }
    refetchDiffusion(queryClient, orpc);
    expect(
      [page, facets, card].map((key) => queryClient.getQueryState(key)?.isInvalidated),
    ).toEqual([true, true, true]);
    expect(queryClient.getQueryState(files)?.isInvalidated).toBe(false);
  });
});
