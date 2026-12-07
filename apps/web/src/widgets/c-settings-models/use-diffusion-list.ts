import { computed } from 'vue';

import {
  catalogContext,
  useDiffusionCatalog,
  useDiffusionFacets,
  useDiffusionView,
} from '../../entities/diffusion/index.ts';
import {
  PROVIDER_FACET_SCOPE,
  LOCAL_SOURCES,
  providerCounts,
  useCatalogFacets,
  usePagedList,
} from '../../shared/lib/index.ts';

/**
 * The catalog tab's list and the filter's counts: the pages the studio has answered so far for the view's sort, filters, search text
 * and wide search (it sorts, filters, narrows and cuts; `usePagedList` joins the loaded pages), the PC the marks were judged for (`context`, the last
 * page's) and the next page (`loadMore`). A wide search lists what Hugging Face finds for its text, so the same text does not narrow it again. The counts of the popover (`open`, `facets`, `expand`) are `useCatalogFacets`'.
 */
export function useDiffusionList(enabled: () => boolean) {
  const view = useDiffusionView();
  const query = computed(() => ({
    sort: view.sort,
    filters: view.filters,
    installed: view.installed,
    narrow: view.wide === null ? view.search : '',
    search: view.wide,
  }));
  // the total without the toggle: asked only while it is on
  const whole = useDiffusionCatalog(
    () => ({ ...query.value, installed: false }),
    () => enabled() && view.installed,
  );
  const paged = usePagedList(useDiffusionCatalog(query, enabled), (entry) => entry.id, {
    data: whole.data,
    isPlaceholderData: whole.isPlaceholderData,
    on: () => view.installed,
  });
  const last = paged.last;

  const counts = useCatalogFacets(enabled, (scope, on) => useDiffusionFacets(query, scope, on));
  // the head's provider choice: how many models each provider has under the query
  const providerFacets = useDiffusionFacets(query, () => PROVIDER_FACET_SCOPE, enabled);

  return {
    rows: paged.rows,
    total: paged.total,
    whole: paged.whole,
    /** The PC the marks were judged for; null until a page has arrived. */
    context: computed(() =>
      paged.held.value === undefined ? null : catalogContext(paged.held.value),
    ),
    /** The last page's answer (the pin of the templates, whether a GPU was read). */
    latest: last,
    /** How the pages stand (`PagedState`). */
    state: paged.state,
    loadMore: paged.loadMore,
    retry: paged.retry,
    /** Whether the filter popover is open, the counts of its fields and «Ще N» of one (`useCatalogFacets`). */
    ...counts,
    /** How many models each provider has under the query: the head's provider choice. */
    providers: computed(() => providerCounts(providerFacets.data.value, LOCAL_SOURCES.models)),
  };
}
