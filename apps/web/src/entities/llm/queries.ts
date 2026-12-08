import { HUB_PAGE } from '@onart/contracts';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { HubSort } from './hub-view.ts';
import type { Filters } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * Where the studio's llama-server stands (`llm.server`); `app/event-cache.ts` writes every `llm.server` event into it. A reader that needs it only
 * at times passes `enabled`: nothing is asked while it is false.
 */
export function useLlmServer(enabled: MaybeRefOrGetter<boolean> = true) {
  const { orpc } = useStudioApi();
  return useQuery({
    ...orpc.llm.server.queryOptions(),
    enabled: computed(() => toValue(enabled)),
  });
}

/** The models on this PC (`llm.installed`): refetched on `settings.changed` and on `llm.hub` `installed`. */
export function useLlmInstalled() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.llm.installed.queryOptions());
}

/** What the «Асистент» list is asked for: the wide search text (null = the studio's catalog) and how the studio sorts, filters and narrows it. */
export interface LlmHubQuery {
  /** A wide search over all of Hugging Face (3–60 characters), or null for the studio's catalog. */
  search: string | null;
  sort: HubSort;
  /** The chosen filters (`{}` = the defaults of every field: «Підтримуються»). */
  filters: Filters;
  /** Only the repos with a file on this PC («Лише встановлені»). */
  installed: boolean;
  /** The text the repo id must hold (at most 60 characters), '' for none. */
  narrow: string;
}

/** The `search` an `llm.hubList` query key was made for (null for the catalog), read back from the key; `undefined` when the key is not one. */
function searchOfKey(key: readonly unknown[] | undefined): string | null | undefined {
  const input: unknown = (key?.[1] as { input?: unknown } | undefined)?.input;
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const { search } = input as { search?: unknown };
  return typeof search === 'string' ? search : null;
}

/**
 * The Hugging Face GGUF catalog (`llm.hubList`) as pages of 50: the studio sorts, filters by memory, narrows by the typed text
 * and cuts (`next` is the cursor of the next page), so the SPA holds only what the user has scrolled to. `fetchNextPage` brings the
 * next one. With `search` the same pages come from a wide search over all of Hugging Face. Changing the sort, the filter or the narrowing text keeps the previous answer as the placeholder (the list draws its wait, not those rows) until the new first page arrives; changing
 * between the catalog and a wide search does not (it is another list). `app/event-cache.ts` patches file states into the loaded pages
 * and an `llm.hub` event refetches just those pages. `shallow`: the pages are not made reactive deep down, so a row's repo keeps its
 * identity (structural sharing) and a row that did not change is not drawn again.
 */
export function useLlmHubList(
  query: MaybeRefOrGetter<LlmHubQuery>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.llm.hubList.infiniteOptions({
      input: computed(() => {
        const { search, sort, filters, installed, narrow } = toValue(query);
        return (cursor: number | undefined) => ({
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
        searchOfKey(previousQuery?.queryKey) === toValue(query).search ? previous : undefined,
      enabled: computed(() => toValue(enabled)),
      shallow: true,
    }),
  );
}

/**
 * The counts of the filter popover (`llm.hubFacets`): for the wide search, the filters, the installed-only choice and the narrowing text in force, per field the
 * values with how many repos have each. Asked while the popover is open (`enabled`) and again after each change; `scope` is `{ field, all: true }` for one field's whole list («Ще N»).
 * The old counts stay on screen until the new ones arrive.
 */
export function useLlmHubFacets(
  query: MaybeRefOrGetter<Omit<LlmHubQuery, 'sort'>>,
  scope: MaybeRefOrGetter<{ field: string; all: true } | null>,
  enabled: MaybeRefOrGetter<boolean>,
) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.llm.hubFacets.queryOptions({
      input: computed(() => {
        const { search, filters, installed, narrow } = toValue(query);
        return {
          ...(search === null ? {} : { search }),
          filters,
          installed,
          narrow,
          ...(toValue(scope) ?? {}),
        };
      }),
      placeholderData: (previous) => previous,
      enabled: computed(() => toValue(enabled)),
    }),
  );
}

/** One repo of that list in full (`llm.hubDetail`); a refusal (nothing cached and offline) is the empty state, so it is not retried. */
export function useLlmHubDetail(repo: MaybeRefOrGetter<string | null>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.llm.hubDetail.queryOptions({
      input: computed(() => ({ repo: toValue(repo) ?? '' })),
      enabled: computed(() => toValue(repo) !== null),
      retry: false,
    }),
  );
}

/** How long an assistant server's check holds before a reader asks again. */
const LLM_CHECK_STALE_MS = 10_000;

/** The query of one assistant server's check (`settings.testLlm` of that server; `undefined`, the server in use), under its own key. */
const llmCheckQuery = (
  client: ReturnType<typeof useStudioApi>['client'],
  server: string | undefined,
) => ({
  queryKey: ['llm-check', server ?? null] as const,
  queryFn: () => client.settings.testLlm(server === undefined ? undefined : { server }),
  staleTime: LLM_CHECK_STALE_MS,
  retry: false,
});

/**
 * The connection check of «Інший сервер» (`settings.testLlm`): its own query under a plain key and the id of the server in use (`server`), so a
 * model pick (`settings.changed`) does not repeat it and a server chosen in its place is asked at once. It is refetched by whoever watches the
 * address and the key (`widgets/c-settings-cloud`) and by the button; an answer under 10 s old is not asked for again when the card opens.
 */
export function useLlmCheck(
  enabled: MaybeRefOrGetter<boolean>,
  server?: MaybeRefOrGetter<string | undefined>,
) {
  const { client } = useStudioApi();
  return useQuery(
    computed(() => ({
      ...llmCheckQuery(client, toValue(server)),
      enabled: toValue(enabled),
    })),
  );
}

/** The checks of the assistant's servers `ids`, one query each under the key {@link useLlmCheck} shares for the server in use. */
export function useLlmServerChecks(ids: MaybeRefOrGetter<readonly string[]>) {
  const { client } = useStudioApi();
  return useQueries({
    queries: computed(() => toValue(ids).map((id) => llmCheckQuery(client, id))),
  });
}
