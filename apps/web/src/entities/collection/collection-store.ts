import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { CollectionId } from '@onart/contracts';

/**
 * The one request between the places that make a collection and the foot that shows it (UI state, Pinia): saving frames to
 * «Нова добірка» (the gallery's menu or bar) asks that the new row's name opens for typing, whichever door made it.
 */
export const useCollectionStore = defineStore('collection', () => {
  /** The collection just made whose name waits to be typed; the foot that draws its row takes the request. */
  const renaming = ref<CollectionId | null>(null);

  /** Asks the foot to open the name of `id`. */
  function ask(id: CollectionId): void {
    renaming.value = id;
  }

  /** The name of `id` is closed (typed, kept or dropped): the request ends. */
  function done(id: CollectionId): void {
    if (renaming.value === id) {
      renaming.value = null;
    }
  }

  return { renaming, ask, done };
});
