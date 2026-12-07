import { HUB_PAGE } from '@onart/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { narrowOf } from '../../shared/lib/index.ts';

import type { DiffusionSort, Filters } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** What the catalog is asked for: how the studio sorts, filters and narrows it. */
export interface DiffusionQuery {
  sort: DiffusionSort;
  /** The chosen filters (`{}` = the defaults: the memory select reads its own). */
  filters: Filters;
  /** Only the rows with a chosen file on this PC («Лише встановлені»). */
  installed: boolean;
  /** The text a row's name, id, maker or size must hold, '' for none. */
  narrow: string;
  /** The text the studio is asked to search all of Hugging Face for (a wide search: the list is what it finds), or null for the studio's own list. */
  search: string | null;
}

/**
 * The «Моделі зображень» catalog (`models.catalog`) as pages of 50: the studio sorts, filters, narrows and cuts (`next` is the
 * cursor of the next page), so the SPA holds only what the user has scrolled to. `fetchNextPage` brings the next one. Off while `enabled` is
 * false (the tab is not on screen). Changing the sort, the filters or the text keeps the previous answer as the placeholder (`isPlaceholderData`: the list draws its wait, not those rows) until the new first page arrives.
 * `app/event-cache.ts` refetches just the loaded pages on a download's end and on `settings.changed`. `shallow`: a row keeps its
 * identity (structural sharing), so a row that did not change is not drawn again.
 */
export function useDiffusionCatalog(
  query: MaybeRefOrGetter<DiffusionQuery>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.models.catalog.infiniteOptions({
      input: computed(() => {
        const { sort, filters, installed, narrow, search } = toValue(query);
        return (cursor: number | undefined) => ({
          ...(search === null ? {} : { search }),
          sort,
          filters,
          installed,
          narrow: narrowOf(narrow),
          limit: HUB_PAGE.default,
          ...(cursor === undefined ? {} : { cursor }),
        });
      }),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => last.next ?? undefined,
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(enabled)),
      shallow: true,
    }),
  );
}

/**
 * The counts of the filter popover (`models.catalogFacets`): for the filters and the narrowing text in force, per field the values with how many rows
 * have each. Asked while the popover is open (`enabled`) and again after each change; `field` + `all` asks one field's whole list («Ще N»).
 * The old counts stay on screen until the new ones arrive.
 */
export function useDiffusionFacets(
  query: MaybeRefOrGetter<Pick<DiffusionQuery, 'filters' | 'installed' | 'narrow' | 'search'>>,
  scope: MaybeRefOrGetter<{ field: string; all: true } | null>,
  enabled: MaybeRefOrGetter<boolean>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.models.catalogFacets.queryOptions({
      input: computed(() => {
        const { filters, installed, narrow, search } = toValue(query);
        const expanded = toValue(scope);
        return {
          ...(search === null ? {} : { search }),
          filters,
          installed,
          narrow: narrowOf(narrow),
          ...(expanded ?? {}),
        };
      }),
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(enabled)),
    }),
  );
}

/**
 * One catalog model in full (`models.detail`); a Hugging Face repo is opened by its `repo` too, so a repo only a search found opens without it.
 * A refusal (a model the catalog does not list) is the empty state, so it is not retried.
 */
export function useDiffusionDetail(
  id: MaybeRefOrGetter<string | null>,
  repo?: MaybeRefOrGetter<string | undefined>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.models.detail.queryOptions({
      input: computed(() => {
        const given = toValue(repo);
        return { id: toValue(id) ?? '', ...(given === undefined ? {} : { repo: given }) };
      }),
      enabled: computed(() => toValue(id) !== null),
      retry: false,
    }),
  );
}
