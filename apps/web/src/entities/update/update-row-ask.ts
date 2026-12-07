import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * An ask to show the «Оновлення» row (UI state): the top bar's update button sets it, and the row, once it is on screen, takes it and scrolls
 * itself into view. A row that is not mounted yet keeps the ask until it is.
 */
export const useUpdateRowAsk = defineStore('update-row-ask', () => {
  const pending = ref(false);

  /** Asks for the row to be shown. */
  function ask(): void {
    pending.value = true;
  }

  /** The row heard it. */
  function take(): void {
    pending.value = false;
  }

  return { pending, ask, take };
});
