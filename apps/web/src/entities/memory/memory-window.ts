import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * The memory window's open state (UI state): the pill's click and [G] / [Alt]+[G] open and close it, the toast's
 * «Памʼять» opens it on the row whose line says why; and the count of answered acts the pill watches to re-read at once.
 * Server state never lives here (it is `memory.status`).
 */
export const useMemoryWindowStore = defineStore('memory-window', () => {
  /** The window is open. */
  const open = ref(false);

  /** How many acts (load, unload, cancel) the studio has answered: the pill re-reads the memory at each, so it follows a click at once. */
  const acted = ref(0);

  /** An act was answered: the memory moved (the lane took it, or refused), the pill reads it now instead of at the next poll. */
  function noteAct(): void {
    acted.value += 1;
  }

  /** Opens or closes the window (the pill, [G]). */
  function toggle(): void {
    open.value = !open.value;
  }

  /** A modal (the settings window) stands over the page: `show` opens nothing until it is gone. The pill sets it. */
  const blocked = ref(false);

  /** Opens the window (the toast's «Памʼять», [Alt]+[G]); nothing while a modal stands over the page, which is the one layer. */
  function show(): void {
    if (!blocked.value) {
      open.value = true;
    }
  }

  /** Closes the window (the settings window opened over it). */
  function hide(): void {
    open.value = false;
  }

  return { open, acted, blocked, noteAct, toggle, show, hide };
});
