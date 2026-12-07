import { HUB_PAGE } from '@onart/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { HubSort } from './hub-view.ts';
import type { Filters } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * The LoRA catalog judged against `model` (`loras.list`): ONE query for the whole SPA, so the «LoRA» catalog and the
 * parameters panel share a cache entry. Off while there is no model. The files' own events do not exist; a download's end and a
 * trigger edit invalidate it.
 */
export function useLoraCatalog(model: MaybeRefOrGetter<string | undefined>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.loras.list.queryOptions({
      input: computed(() => ({ model: toValue(model) ?? '' })),
      enabled: computed(() => toValue(model) !== undefined),
    }),
  );
}

/** What the Hugging Face list is asked for: the model whose hub bases to list and how the studio sorts, filters and narrows it. */
export interface LoraHubQuery {
  /** The model whose hub bases to list; undefined keeps the query off. */
  model: string | undefined;
  /** A wide search over all of Hugging Face (3–60 characters), or null for the model's own list. */
  search: string | null;
  sort: HubSort;
  /** The chosen filters (`{}` = the defaults of every field). */
  filters: Filters;
  /** Only the repos with a file on this PC («Лише встановлені»; a file the hub does not know is a row of its own). */
  installed: boolean;
  /** The text the repo id must hold (at most 60 characters), '' for none. */
  narrow: string;
}

/** The list an `loras.hubList` query key was made for (its `model` and wide `search`), read back from the key; `undefined` when the key is not one. */
function listOfKey(key: readonly unknown[] | undefined): string | undefined {
  const input: unknown = (key?.[1] as { input?: unknown } | undefined)?.input;
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const { model, search } = input as { model?: unknown; search?: unknown };
  return typeof model === 'string' ? listName(model, search) : undefined;
}

/** Tells two lists apart: another model or another wide search is another list. */
const listName = (model: string, search: unknown): string =>
  JSON.stringify([model, typeof search === 'string' ? search : null]);

/**
 * The Hugging Face LoRAs for `model`'s hub bases (`loras.hubList`) as pages of 50: the studio sorts, filters,
 * narrows by the typed text and cuts (`next` is the cursor of the next page), so the SPA holds only what the user has scrolled to;
 * `fetchNextPage` brings the next one. With `search` the same pages come from a wide search over all of Hugging Face. Changing the sort, the filters or the text keeps the previous answer as the placeholder (the list draws its wait, not those rows) until the new first page arrives;
 * changing the model or the wide search does not (it is another list). `app/event-cache.ts` patches file states into the loaded pages and an
 * `loras.hub` event refetches just those pages. `shallow`: a row's repo keeps its identity, so a row that did not change is not drawn again.
 */
export function useHubList(
  query: MaybeRefOrGetter<LoraHubQuery>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.loras.hubList.infiniteOptions({
      input: computed(() => {
        const { model, search, sort, filters, installed, narrow } = toValue(query);
        return (cursor: number | undefined) => ({
          model: model ?? '',
          ...(search === null ? {} : { search }),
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
      placeholderData: (previous, previousQuery) =>
        listOfKey(previousQuery?.queryKey) ===
        listName(toValue(query).model ?? '', toValue(query).search)
          ? previous
          : undefined,
      enabled: computed(() => toValue(query).model !== undefined && toValue(enabled)),
      shallow: true,
    }),
  );
}

/**
 * The counts of the filter popover (`loras.hubFacets`): for the model, the filters and the narrowing text in force, per field the values with how many repos
 * have each. Asked while the popover is open (`enabled`) and again after each change; `scope` is `{ field, all: true }` for one field's whole list («Ще N»).
 * The old counts stay on screen until the new ones arrive; `app/event-cache.ts` reads them again when the studio's fill changed the rows.
 */
export function useHubFacets(
  query: MaybeRefOrGetter<Omit<LoraHubQuery, 'sort'>>,
  scope: MaybeRefOrGetter<{ field: string; all: true } | null>,
  enabled: MaybeRefOrGetter<boolean>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.loras.hubFacets.queryOptions({
      input: computed(() => {
        const { model, search, filters, installed, narrow } = toValue(query);
        return {
          model: model ?? '',
          ...(search === null ? {} : { search }),
          filters,
          installed,
          narrow,
          ...(toValue(scope) ?? {}),
        };
      }),
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(query).model !== undefined && toValue(enabled)),
    }),
  );
}

/** One repo of that list in full (`loras.hubDetail`); a refusal (nothing cached and offline) is the empty state, so it is not retried. */
export function useHubDetail(
  model: MaybeRefOrGetter<string | undefined>,
  repo: MaybeRefOrGetter<string | null>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.loras.hubDetail.queryOptions({
      input: computed(() => ({ model: toValue(model) ?? '', repo: toValue(repo) ?? '' })),
      enabled: computed(() => toValue(model) !== undefined && toValue(repo) !== null),
      retry: false,
    }),
  );
}
