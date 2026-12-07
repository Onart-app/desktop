import { computed } from 'vue';

import type { HubFetchState } from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';
import type { Ref } from 'vue';

/** A page of a paged hub list: its rows, named `items`. */
interface RowsPage<Row> {
  items: Row[];
}

/** A page with the count of all the rows that match (`total`): the last page's is the freshest. */
type CountedPage<Row> = RowsPage<Row> & { total: number; hidden?: number };

/**
 * The loaded pages of a hub list with `change` applied to every row. A row `change` returns as it got it, and so a page with no changed
 * row, and the whole data when no page changed, keep their identity: a download's progress redraws only the row it is about.
 * `undefined` (a cold query) stays `undefined`.
 */
export function mapPagedRows<Row, Page extends RowsPage<Row>>(
  data: InfiniteData<Page> | undefined,
  change: (row: Row) => Row,
): InfiniteData<Page> | undefined {
  if (data === undefined) {
    return data;
  }
  const pages = data.pages.map((page) => {
    const items = page.items.map(change);
    return items.some((row, at) => row !== page.items[at]) ? { ...page, items } : page;
  });
  return pages.some((page, at) => page !== data.pages[at]) ? { ...data, pages } : data;
}

/**
 * The rows of the loaded pages in one list. A row two pages both hold (it moved between two calls while the studio's background fill
 * changed the order) is kept once, at its first place, under its `keyOf`, and a row keeps its object, so a row that did not change is
 * not drawn again.
 */
export function joinPages<Row>(
  pages: readonly RowsPage<Row>[],
  keyOf: (row: Row) => string,
): readonly Row[] {
  const seen = new Set<string>();
  const joined: Row[] = [];
  for (const row of pages.flatMap((page) => page.items)) {
    const key = keyOf(row);
    if (!seen.has(key)) {
      seen.add(key);
      joined.push(row);
    }
  }
  return joined;
}

/** What an infinite query of a catalog's list gives `usePagedList` (vue-query's `useInfiniteQuery` result has all of these). */
export interface PagedQuery<Page> {
  readonly data: Readonly<Ref<InfiniteData<Page> | undefined>>;
  readonly hasNextPage: Readonly<Ref<boolean>>;
  readonly isFetchingNextPage: Readonly<Ref<boolean>>;
  /** The rows shown are the previous choice's, kept while the new first page comes (the list draws its wait, not them). */
  readonly isPlaceholderData: Readonly<Ref<boolean>>;
  readonly isPending: Readonly<Ref<boolean>>;
  readonly isError: Readonly<Ref<boolean>>;
  readonly fetchNextPage: () => Promise<unknown>;
  /** Asks for the loaded pages again (the network's empty state's retry). */
  readonly refetch: () => Promise<unknown>;
}

/**
 * The first page of the list the toggle's off state shows, asked only while «Лише встановлені» is on (the query's own `enabled`): its
 * `total` is the M of «N з M», and turning the toggle off draws the list from the same cache entry.
 */
export type WholeQuery<Page> = Pick<PagedQuery<Page>, 'data' | 'isPlaceholderData'> & {
  /** Whether the toggle is on: the total counts only then, whatever an earlier answer still holds in the cache. */
  on: () => boolean;
};

/**
 * Whether a list is waiting for the answer of the choice in force: the query has none yet, or it moved to another choice (a source, a
 * filter, the sort, the installed toggle, a text) and what is drawn is only the previous choice's, so it is not shown as current. The
 * next page of the same choice is not this wait (`isFetchingNextPage`): its rows stay.
 */
export const waitsForFirst = (pending: boolean, placeholder: boolean): boolean =>
  pending || placeholder;

/** How a paged list stands; what the list body (`c-hub-list`) draws before and after its rows. */
export interface PagedState {
  /** The first page is on its way. */
  pending: boolean;
  /** The studio did not answer and there is nothing to show. */
  failed: boolean;
  /** A page after the ones shown remains. */
  more: boolean;
  /** The next page is on its way. */
  loading: boolean;
}

/**
 * The empty states of a catalog's list; `filters` is the one a catalog that narrows by fields has (the «Моделі зображень» list); `saved` is a search
 * that found nothing in the saved list while the network is away, so the list may lack what the network would show.
 */
export type EmptyKind = 'none' | 'search' | 'network' | 'filters' | 'saved';

/** What a catalog's list body (`c-hub-list`) is told beside its rows: how the pages stand and which empty state to draw. */
export type HubListState = PagedState & { empty: EmptyKind };

/**
 * The pages a catalog's list has loaded, as one list for all three catalogs: the studio sorts, filters, narrows and cuts; this
 * joins the pages (`rows`, a row two pages hold once, at its first place), says how many rows match in all (`total`, from the last page,
 * the freshest), how the pages stand (`state`) and asks for the next page (`loadMore`, called when the list's end marker comes into
 * view; it does nothing while a page is on its way or the rows shown are only the previous query's). `first` and `last` are the loaded
 * pages' ends, for the answers that ride with a page (the freshness, the PC the marks were judged for); while the list waits for the answer of a new
 * choice (the rows held are the previous choice's) they and the counts read as not arrived, so a status line never says an old count.
 */
export function usePagedList<Page extends CountedPage<unknown>>(
  query: PagedQuery<Page>,
  keyOf: (row: Page['items'][number]) => string,
  wholeQuery?: WholeQuery<Page>,
) {
  const pages = computed(() => query.data.value?.pages ?? []);
  const rows = computed(() => joinPages<Page['items'][number]>(pages.value, keyOf));
  // what the answer of the choice in force says: nothing while the pages held are the previous choice's
  const answered = computed(() => (query.isPlaceholderData.value ? [] : pages.value));
  const last = computed(() => answered.value.at(-1));
  const state = computed<PagedState>(() => ({
    pending: waitsForFirst(query.isPending.value, query.isPlaceholderData.value),
    failed: query.isError.value && query.data.value === undefined,
    more: query.hasNextPage.value,
    loading: query.isFetchingNextPage.value,
  }));

  function loadMore(): void {
    if (
      query.hasNextPage.value &&
      !query.isFetchingNextPage.value &&
      !query.isPlaceholderData.value
    ) {
      void query.fetchNextPage();
    }
  }

  return {
    rows,
    first: computed(() => answered.value[0]),
    last,
    /** The last page held, even while it is the previous choice's (what does not change with the choice: the PC the marks were judged for). */
    held: computed(() => pages.value.at(-1)),
    total: computed(() => last.value?.total ?? 0),
    /** The total of the same query without the «Лише встановлені» toggle (`WholeQuery`); undefined until it is known. */
    whole: computed(() =>
      wholeQuery === undefined || !wholeQuery.on() || wholeQuery.isPlaceholderData.value
        ? undefined
        : wholeQuery.data.value?.pages[0]?.total,
    ),
    hidden: computed(() => last.value?.hidden ?? 0),
    state,
    loadMore,
    /** Asks the loaded pages again. */
    retry: (): void => void query.refetch(),
  };
}

/** A cut the user made of a list: a typed text or a wide search (`search`), the toggle «Лише встановлені» (`installed`) or a filter field (`filters`). */
export type ListCut = 'search' | 'installed' | 'filters';

/** The cuts of a catalog on the one head: a typed `search` text, the `installed` toggle, and the `tags` of the fields that filter now. */
export const catalogCuts = (search: string, tags: number, installed: boolean): ListCut[] => [
  ...(search.trim() === '' ? [] : (['search'] as const)),
  ...(installed ? (['installed'] as const) : []),
  ...(tags === 0 ? [] : (['filters'] as const)),
];

/**
 * Which empty state a list draws when it has no rows. `first` is the first page's answer (undefined before it came); a page with a `fetch`
 * that is offline with nothing cached is the network's. The cuts the user made decide the rest: a search that found nothing is a search's
 * («Нічого не знайдено»; «Немає у збереженому списку» while the network is away), a filter that leaves nothing is the filters' («Немає моделей для цих фільтрів»), and the search wins when both cut;
 * with «Лише встановлені» on (and no search) the catalog has none installed, its own words, whatever the tags; no cut at all means the catalog is empty (its own words).
 */
export function hubEmptyKind(
  first: { fetch?: HubFetchState } | undefined,
  count: number,
  cuts: readonly ListCut[],
): EmptyKind {
  if (first === undefined || count > 0) {
    return 'none';
  }
  if (first.fetch?.state === 'offline' && first.fetch.fetchedAt === undefined) {
    return 'network';
  }
  if (cuts.includes('search')) {
    return first.fetch?.state === 'offline' ? 'saved' : 'search';
  }
  // the toggle hides the list, not the tags: with it on and nothing found, the catalog says it has none of its own
  if (cuts.includes('installed')) {
    return 'none';
  }
  return cuts.includes('filters') ? 'filters' : 'none';
}

/**
 * Whether the empty state offers «Показати всі» (the next step out of it): the user's own cuts left nothing, so clearing them shows the
 * catalog: a search's or the filters' empty state, or «Лише встановлені» on (`installed`; undefined: the catalog has no toggle) over an empty
 * catalog's words. The network's and the catalog's own empty states have nothing to clear.
 */
export function offersShowAll(empty: EmptyKind, installed: boolean | undefined): boolean {
  return (
    empty === 'search' ||
    empty === 'saved' ||
    empty === 'filters' ||
    (empty === 'none' && installed === true)
  );
}

/** How a catalog's rows are keyed (`keyOf`, a repo by default) and where its whole total comes from (`whole`; a catalog without the toggle has none). */
interface HubPagesOptions<Page extends CountedPage<unknown>> {
  keyOf?: (row: Page['items'][number]) => string;
  whole?: WholeQuery<Page>;
}

/**
 * `usePagedList` of a Hugging Face catalog's pages (a row is a `repo`; a page carries the freshness, `fetch`): the list's `state` with
 * its `empty` kind, `fetch` (how the data stands) and `items`, the rows as the catalog's entity words them (`rowItem`; it reads what
 * the words depend on, so the items follow it). `cuts` are what the user cut the list by (`hubEmptyKind` says which empty state they leave).
 * A catalog whose rows are not repos (the helper models': a row is a file with an `id`) says how a row is keyed with `keyOf`.
 */
export function useHubPages<Page extends CountedPage<unknown> & { fetch: HubFetchState }, Item>(
  query: PagedQuery<Page>,
  cuts: () => readonly ListCut[],
  rowItem: (row: Page['items'][number]) => Item,
  { keyOf = (row) => (row as { repo: string }).repo, whole }: HubPagesOptions<Page> = {},
) {
  const paged = usePagedList(query, keyOf, whole);
  const empty = computed(() => hubEmptyKind(paged.first.value, paged.rows.value.length, cuts()));
  return {
    rows: paged.rows,
    items: computed(() => paged.rows.value.map(rowItem)),
    total: paged.total,
    whole: paged.whole,
    hidden: paged.hidden,
    loadMore: paged.loadMore,
    retry: paged.retry,
    /** How the data stands (the first page's `fetch`); undefined until a page has arrived. */
    fetch: computed(() => paged.first.value?.fetch),
    state: computed<HubListState>(() => ({ ...paged.state.value, empty: empty.value })),
  };
}
