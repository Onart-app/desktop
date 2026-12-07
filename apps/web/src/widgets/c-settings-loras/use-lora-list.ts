import { computed } from 'vue';

import {
  loraCard,
  loraSources,
  useHubFacets,
  useHubList,
  useLoraHubView,
} from '../../entities/lora/index.ts';
import {
  narrowOf,
  PROVIDER_FACET_SCOPE,
  providerCounts,
  useCatalogFacets,
  useHubPages,
} from '../../shared/lib/index.ts';

import type { LoraHubQuery } from '../../entities/lora/index.ts';
import type { ListCut, SlotContext } from '../../shared/lib/index.ts';
import type { Provider } from '@onart/contracts';

/**
 * The list and the filter's counts: the pages the studio has answered so far for `model` and the
 * view's sort, filters, «Лише встановлені», typed text and wide search, joined by `useHubPages` and worded as cards for the slot `context` (the session's failures, the device). `cuts`
 * are what the user cut the list by (a typed text, a filter with a tag): a list they leave empty reads «Нічого не знайдено» or «Немає моделей для цих
 * фільтрів», not «LoRA немає». `model` undefined keeps the query off. The counts of the popover (`open`, `facets`, `expand`) are `useCatalogFacets`'.
 */
export function useLoraList(
  model: () => string | undefined,
  context: () => SlotContext,
  cuts: () => readonly ListCut[],
) {
  const view = useLoraHubView();
  const query = computed<LoraHubQuery>(() => ({
    model: model(),
    search: view.wide,
    sort: view.sort,
    filters: view.filters,
    installed: view.installed,
    // a wide search lists what the studio found for the text: the same text does not narrow it again
    narrow: view.wide === null ? narrowOf(view.search) : '',
  }));
  const hubList = useHubList(query);
  // the total without the toggle: asked only while it is on
  const whole = useHubList(
    () => ({ ...query.value, installed: false }),
    () => view.installed,
  );
  const pages = useHubPages(hubList, cuts, (repo) => loraCard(repo, context()), {
    whole: {
      data: whole.data,
      isPlaceholderData: whole.isPlaceholderData,
      on: () => view.installed,
    },
  });
  // the providers the model's list draws on, from its first page: Hugging Face's only when the answer names none; undefined until a page has come
  const listed = computed<Provider[] | undefined>(() => {
    const first = hubList.data.value?.pages[0];
    return first === undefined ? undefined : (first.sources ?? ['huggingface']);
  });
  const counts = useCatalogFacets(
    () => model() !== undefined,
    (scope, on) => useHubFacets(query, scope, on),
  );
  // the head's provider choice: how many repos each provider has under the query, asked whenever the list is
  const providerFacets = useHubFacets(
    query,
    () => PROVIDER_FACET_SCOPE,
    () => model() !== undefined,
  );
  const providers = computed(() =>
    providerCounts(
      providerFacets.data.value,
      loraSources(listed.value, [view.filters.provider ?? []].flat()),
    ),
  );
  return { ...pages, ...counts, providers, listed };
}
