import { computed } from 'vue';

import { llmCard, useLlmHubFacets, useLlmHubList } from '../../entities/llm/index.ts';
import {
  fitReading,
  narrowOf,
  PROVIDER_FACET_SCOPE,
  LOCAL_SOURCES,
  providerCounts,
  useCatalogFacets,
  useHubPages,
} from '../../shared/lib/index.ts';

import type { ListSlotContext, LlmHubQuery, useLlmView } from '../../entities/llm/index.ts';
import type { ListCut } from '../../shared/lib/index.ts';

/**
 * The list and the filter's counts: the pages the studio has answered so far for the view's sort, filters, «Лише встановлені», narrowing text and wide search,
 * joined by `useHubPages` and worded as cards for the slot `context` (the session's failures, the device). `cuts` are what the user cut the list by (a typed text, a wide search, a filter with a tag; it is told `hasGpu`, so it counts the tags the head shows): a list they leave empty reads «Нічого не знайдено» or «Немає моделей для цих
 * фільтрів», not «Моделей немає». `hasGpu` is whether the studio read the GPU (the first page's `gpu`): without it «Памʼять» filters nothing and is not offered. The counts of the
 * popover (`open`, `facets`, `expand`) are `useCatalogFacets`'.
 */
export function useLlmList(
  view: ReturnType<typeof useLlmView>,
  context: () => ListSlotContext,
  cuts: (hasGpu: boolean) => readonly ListCut[],
) {
  const query = computed<LlmHubQuery>(() => ({
    search: view.wide,
    sort: view.sort,
    filters: view.filters,
    installed: view.installed,
    // a wide search lists what the studio found for the text: the same text does not narrow it again
    narrow: view.wide === null ? narrowOf(view.search) : '',
  }));
  const list = useLlmHubList(query);
  // the total without the toggle: asked only while it is on
  const whole = useLlmHubList(
    () => ({ ...query.value, installed: false }),
    () => view.installed,
  );
  const hasGpu = computed(() => list.data.value?.pages[0]?.gpu !== null);
  /** What the answer's fits were judged with: the first page's reading, none until it arrives. */
  const reading = computed(() => {
    const first = list.data.value?.pages[0];
    return first === undefined ? { gpuTotalMb: null, ramMb: null } : fitReading(first);
  });
  const pages = useHubPages(
    list,
    () => cuts(hasGpu.value),
    (repo) => llmCard(repo, context(), reading.value),
    {
      whole: {
        data: whole.data,
        isPlaceholderData: whole.isPlaceholderData,
        on: () => view.installed,
      },
    },
  );
  const counts = useCatalogFacets(
    () => true,
    (scope, on) => useLlmHubFacets(query, scope, on),
  );
  const providerFacets = useLlmHubFacets(
    query,
    () => PROVIDER_FACET_SCOPE,
    () => true,
  );
  return {
    ...pages,
    ...counts,
    /** How many repos each provider has under the query: the head's provider choice. */
    providers: computed(() => providerCounts(providerFacets.data.value, LOCAL_SOURCES.llm)),
    /** The studio read the GPU (so «Памʼять» means something); true until the first page says otherwise. */
    hasGpu,
  };
}
