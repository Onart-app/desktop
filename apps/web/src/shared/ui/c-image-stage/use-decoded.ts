import { computed, ref, watch } from 'vue';

import type { ComputedRef, Ref } from 'vue';

/** What `useDecoded` gives the picture that stands a stand-in in for its original. */
export interface Decoded {
  /** The template ref of the original's `<img>`. */
  original: Ref<HTMLImageElement | null>;
  /** The shown item's original has loaded and decoded: the stand-in goes away then. */
  decoded: ComputedRef<boolean>;
  /** The original's `load` event. */
  onLoad: (event: Event) => void;
}

/**
 * When the original of the item shown (a frame's `/files/<id>`, a model card's picture; `itemKey` tells which item) is
 * ready to replace its stand-in (the gallery's `?w=768`, the phone's `?w=1600`, a card tile's `currentSrc`): once the
 * browser has loaded and decoded it. A picture the browser already holds (a neighbour fetched ahead) is complete
 * before any `load` event, so the watch on the `<img>` covers it; it fires once, when the item's `<img>` appears, and
 * even then waits for `decode()`; when the `<img>` goes away the mark is forgotten. An item that changed meanwhile is
 * ignored.
 */
export function useDecoded(itemKey: () => string): Decoded {
  const decodedKey = ref<string | null>(null);
  const decoded = computed(() => decodedKey.value === itemKey());
  const original = ref<HTMLImageElement | null>(null);

  function whenDecoded(element: HTMLImageElement): void {
    const key = itemKey();
    void element
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (itemKey() === key) {
          decodedKey.value = key;
        }
      });
  }

  watch(original, (element) => {
    if (element === null) {
      // the picture went away (the phone's zoom closed): its next `<img>` is decoded afresh
      decodedKey.value = null;
    } else if (element.complete && element.naturalWidth > 0) {
      whenDecoded(element);
    }
  });

  function onLoad(event: Event): void {
    if (event.target instanceof HTMLImageElement) {
      whenDecoded(event.target);
    } else {
      decodedKey.value = itemKey();
    }
  }

  return { original, decoded, onLoad };
}
