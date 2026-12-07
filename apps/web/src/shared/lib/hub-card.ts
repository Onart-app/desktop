import { computed } from 'vue';

import type { DetailFacts } from './hub-words.ts';
import type { Doc, HubFetchState } from '@onart/contracts';
import type { Ref } from 'vue';

/** What a hub card shows of a repo, whatever the catalog (the part of `LlmHubDetail` and `HubDetail` the frame reads). */
interface CardDetail {
  name: string;
  url: string;
  images: readonly { thumb: string; prompt?: string | undefined }[];
  document: Doc;
  fetch: HubFetchState;
}

/** The query of a card (`useQuery`'s result has all of these). */
export interface CardQuery<Detail> {
  readonly data: Readonly<Ref<Detail | undefined>>;
  readonly isPending: Readonly<Ref<boolean>>;
  readonly isError: Readonly<Ref<boolean>>;
  readonly error: Readonly<Ref<unknown>>;
}

/** The words of one catalog that the frame cannot know: its facts line and why a card has nothing to show. */
export interface CardWords<Detail> {
  facts: (detail: Detail) => DetailFacts;
  gap: (error: unknown) => { text: string; network: boolean };
}

/**
 * The props of a hub card's frame (`c-hub-detail`) from the card's query, for every catalog: the title (the repo's id while the
 * answer is awaited), the page, the wait, why there is nothing to show (`gap`), the facts, the pictures and the README excerpt; the list says how fresh the data is («оновлено о 17:51»), the card never does. The widget binds it with `v-bind`.
 */
export function useHubCard<Detail extends CardDetail>(
  repo: () => string,
  query: CardQuery<Detail>,
  words: CardWords<Detail>,
) {
  return computed(() => {
    const detail = query.data.value;
    const waiting = {
      pending: query.isPending.value,
      gap: query.isError.value ? words.gap(query.error.value) : null,
    };
    if (detail === undefined) {
      return {
        ...waiting,
        title: repo(),
        url: undefined,
        facts: null,
        images: [],
        description: [],
      };
    }
    return {
      ...waiting,
      title: detail.name,
      url: detail.url,
      facts: words.facts(detail),
      images: detail.images,
      description: detail.document,
    };
  });
}
