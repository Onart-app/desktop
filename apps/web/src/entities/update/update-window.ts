import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * Whether the update window was asked for by a press (UI state): the top bar's button and «Оновити» show it, and the window stays open
 * for as long as it holds: from the press to the end of the act, whatever state the act is in. The window's own close lets it go.
 */
export const useUpdateWindow = defineStore('update-window', () => {
  const shown = ref(false);

  /** Asks for the window to stand open. */
  function show(): void {
    shown.value = true;
  }

  /** Lets the window go. */
  function hide(): void {
    shown.value = false;
  }

  return { shown, show, hide };
});
