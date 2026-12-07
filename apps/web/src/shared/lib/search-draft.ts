import { onBeforeUnmount, ref, watch } from 'vue';

import type { Ref } from 'vue';

/** What {@link useSearchDraft} gives a filter row. */
export interface SearchDraft {
  /** The text in the field: bind it with `v-model`. */
  draft: Ref<string>;
  /** Applies what is typed now, without waiting out the pause (Enter in the field). */
  flush: () => void;
}

/**
 * The typed text of a hub's «Пошук» field: `draft` is what the field shows, `apply` is called with it after `delay` ms
 * (150) without a key, so a long list is not re-filtered on every letter, and a search set from elsewhere (`applied` changes to something
 * other than the draft) replaces the typed text and cancels the pending apply. The pause is cleared when the row goes. Call it in `setup`.
 */
export function useSearchDraft(
  applied: () => string,
  apply: (text: string) => void,
  delay = 150,
): SearchDraft {
  const draft = ref(applied());
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(draft, (text) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      apply(text);
    }, delay);
  });
  watch(applied, (text) => {
    if (text !== draft.value) {
      clearTimeout(timer);
      draft.value = text;
    }
  });
  onBeforeUnmount(() => {
    clearTimeout(timer);
  });
  return {
    draft,
    flush: () => {
      clearTimeout(timer);
      apply(draft.value);
    },
  };
}
