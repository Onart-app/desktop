import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { KeptNote } from './delete-words.ts';

/**
 * What the last delete left because another model needs it: a catalog's fact line says it once (a model's toast says it too).
 * A new delete, an undo or leaving the section ends it.
 */
export const useKeptNote = defineStore('kept-note', () => {
  const note = ref<KeptNote | null>(null);
  return { note };
});
