import { defineStore } from 'pinia';
import { ref } from 'vue';

import { isHelperType } from './local-type.ts';

import type { LocalType } from './local-type.ts';

/**
 * The type «Локальні моделі» shows, kept for the window's session: the one the type select of every catalog's head chooses, and the one an old section id, a door or a
 * toast opens the tab at (`pick`).
 */
export const useLocalTypeStore = defineStore('local-type', () => {
  const type = ref<LocalType>('models');

  /** Shows `next`; `helpers` keeps the helper kind already shown, else the first (the upscalers). */
  function pick(next: LocalType | 'helpers'): void {
    type.value = next === 'helpers' ? (isHelperType(type.value) ? type.value : 'upscaler') : next;
  }

  return { type, pick };
});
