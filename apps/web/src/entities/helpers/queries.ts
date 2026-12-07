import { HUB_PAGE, HelperIdSchema } from '@onart/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { PickKind } from './cell-view.ts';
import type { Filters, HelperKind, HelperSort } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** What the catalog's list is asked for: how the studio sorts, filters and narrows it. */
export interface HelperQuery {
  sort: HelperSort;
  filters: Filters;
  /** Only the rows with a file on this PC («Лише встановлені»). */
  installed: boolean;
  /** The text a row's name, author or file must hold (at most 60 characters), '' for none. */
  narrow: string;
}

/**
 * The helper models' catalog (`helpers.list`) as pages of 50: the kinds one after another, the studio sorts, filters and cuts, and the SPA holds only what the user has scrolled to.
 * Changing the sort, the filters or the text keeps the previous answer as the placeholder (`isPlaceholderData`: the list draws its wait, not those rows) until the new first page arrives. The events refetch just the pages already loaded; `shallow` keeps a row's identity.
 */
export function useHelperList(
  query: MaybeRefOrGetter<HelperQuery>,
  asked: MaybeRefOrGetter<boolean> = true,
) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.helpers.list.infiniteOptions({
      input: computed(() => {
        const { sort, filters, installed, narrow } = toValue(query);
        return (cursor: number | undefined) => ({
          sort,
          filters,
          installed,
          narrow,
          limit: HUB_PAGE.default,
          ...(cursor === undefined ? {} : { cursor }),
        });
      }),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => last.next ?? undefined,
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(asked)),
      shallow: true,
    }),
  );
}

/** The counts of the filter popover (`helpers.facets`): asked while it is open (`enabled`), `scope` is one field's whole list. */
export function useHelperFacets(
  query: MaybeRefOrGetter<Omit<HelperQuery, 'sort'>>,
  scope: MaybeRefOrGetter<{ field: string; all: true } | null>,
  enabled: MaybeRefOrGetter<boolean>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.helpers.facets.queryOptions({
      input: computed(() => {
        const { filters, installed, narrow } = toValue(query);
        return { filters, installed, narrow, ...(toValue(scope) ?? {}) };
      }),
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(enabled)),
    }),
  );
}

/** One row in full (`helpers.detail`); a refusal (an id nothing lists) is the empty state, so it is not retried. */
export function useHelperDetail(id: MaybeRefOrGetter<string | null>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.helpers.detail.queryOptions({
      input: computed(() => ({ id: toValue(id) ?? '' })),
      enabled: computed(() => toValue(id) !== null),
      retry: false,
    }),
  );
}

/**
 * The rows a kind's cell holds: the crown first, then what is installed (the studio's order puts both ahead of the rest), at most one page.
 * Read from the sources' cache (`cached`): the cell needs the default's name and the installed files, never a source's refresh, so it is named at once.
 */
export function useHelperChoices(kind: HelperKind) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.helpers.list.queryOptions({
      input: { filters: { kind: [kind] }, sort: 'recommended', limit: HUB_PAGE.max, cached: true },
    }),
  );
}

/** The row the setting names when the cell's rows do not hold it (a file out of the first page): its state says whether the chosen file is here. */
export function usePickedRow(kind: PickKind, file: () => string | undefined, held: () => boolean) {
  return useHelperDetail(() => {
    const name = file();
    const id = HelperIdSchema.safeParse(`${kind}:${(name ?? '').replaceAll('\\', '/')}`);
    return name === undefined || held() || !id.success ? null : id.data;
  });
}

/** The installed image models (`models.list`: what can run now): what the decoders' «Для моделі» filter and the decoder cell's «Авто» name. */
export function useImageModels() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.models.list.queryOptions());
}
