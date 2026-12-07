import { w } from '../i18n/index.ts';
import { computed, watch } from 'vue';

import { hiddenFact } from './hub-words.ts';

import type { ListTotal } from './hub-words.ts';
import type { HubFetchState } from '@onart/contracts';
import type { ComputedRef, Ref } from 'vue';

/** The shortest text a wide search takes (the `search` of a hub's list call). */
const WIDE_MIN = 3;

/** A catalog's view state as the wide search reads it: the typed text and what the studio was asked (null: the catalog's own list). */
export interface WideSearchView {
  search: string;
  wide: string | null;
}

/** What {@link useWideSearch} gives a catalog. */
export interface WideSearch {
  /** The text the list offers to search all of Hugging Face for: long enough, and not asked yet. */
  offer: ComputedRef<string | null>;
  /** Asks for the typed text (Enter in the field, or the offer's press). */
  submit: () => void;
}

/**
 * The wide search of a hub's «Пошук» field: the offer, the ask, and leaving it when the field is emptied or edited, which returns to the
 * catalog's own list. Call it in `setup`.
 */
export function useWideSearch(view: WideSearchView): WideSearch {
  watch(
    () => view.search,
    (text) => {
      if (view.wide !== null && text.trim() !== view.wide) {
        view.wide = null;
      }
    },
  );
  return {
    offer: computed(() => {
      const text = view.search.trim();
      return view.wide === null && text.length >= WIDE_MIN ? text : null;
    }),
    submit: () => {
      const text = view.search.trim();
      if (text.length >= WIDE_MIN) {
        view.wide = text;
      }
    },
  };
}

/** What a catalog's list says of itself, as {@link wideStatus} reads it. */
interface ListFacts {
  fetch: Readonly<Ref<HubFetchState | undefined>>;
  total: Readonly<Ref<number>>;
  hidden: Readonly<Ref<number>>;
  /** The total of the same list without «Лише встановлені»; undefined while the toggle is off or it is not known. */
  whole?: Readonly<Ref<number | undefined>>;
}

/**
 * The status line's first group: the catalog's own freshness and count (`fact`), or, on a wide search, that it is one, with its count in
 * the catalog's word (`count`) and what the filters hide.
 */
export const wideStatus = (
  view: WideSearchView,
  list: ListFacts,
  words: {
    fact: (fetch: HubFetchState, now: Date, count: ListTotal, hidden: number) => string[];
    count: (total: ListTotal) => string;
  },
): ComputedRef<string[]> =>
  computed(() => {
    const fetch = list.fetch.value;
    if (fetch === undefined) {
      return [];
    }
    return view.wide === null
      ? words.fact(
          fetch,
          new Date(),
          { n: list.total.value, whole: list.whole?.value },
          list.hidden.value,
        )
      : [
          w().web.shared.lib.hubWords.wideSearch,
          words.count({ n: list.total.value, whole: list.whole?.value }),
          ...hiddenFact(list.hidden.value),
        ];
  });
