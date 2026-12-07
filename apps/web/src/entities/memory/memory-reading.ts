import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

import { keepFigures, NO_FIGURES } from './memory-view.ts';

import type { KeptFigures } from './memory-view.ts';
import type { ModelMemory } from '@onart/contracts';

/**
 * The memory reading the pill and the window draw (UI state): the last `memory.status` with the PC's figures kept where the
 * studio left them out (`keepFigures`), and the time of the last fresh reading. The pill and the window both read the same
 * status; the state is shared so the window, mounted only while open, never starts from nothing.
 */
export const useMemoryReadingStore = defineStore('memory-reading', () => {
  /** The reading to draw: the last one with the missing figures filled; undefined until one is read. */
  const reading = shallowRef<ModelMemory | undefined>(undefined);
  /** The figures kept for the next reading, and when the last fresh one came. */
  const figures = shallowRef<KeptFigures>(NO_FIGURES);
  let last: ModelMemory | undefined;

  /**
   * Takes a reading of `memory.status`; the same reading taken twice changes nothing, and none (a new key is loading: another
   * model named, a window mounting) keeps the reading it has, so the pill never goes dark between two readings.
   */
  function take(next: ModelMemory | undefined): void {
    if (next === undefined || next === last) {
      return;
    }
    last = next;
    const kept = keepFigures(figures.value, next);
    figures.value = kept.kept;
    reading.value = kept.memory;
  }

  return { reading, figures, take };
});
