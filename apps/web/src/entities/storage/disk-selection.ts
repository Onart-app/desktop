import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

/**
 * The rows ticked in «Дисковий простір» (by the row's `key`): what the studio does not say, so the page and the top bar's window, which sends him to the
 * section with the old engine builds ticked, share it. The section drops a key whose row is gone or cannot be ticked any more.
 */
export const useDiskSelection = defineStore('disk-selection', () => {
  const picked = shallowRef<ReadonlySet<string>>(new Set());

  /** Ticks `key`, or unticks it when it is ticked. */
  function toggle(key: string): void {
    const next = new Set(picked.value);
    if (!next.delete(key)) {
      next.add(key);
    }
    picked.value = next;
  }

  /** Ticks `keys` besides what is ticked. */
  function add(keys: Iterable<string>): void {
    picked.value = new Set([...picked.value, ...keys]);
  }

  /** Unticks every row. */
  function clear(): void {
    picked.value = new Set();
  }

  /** Keeps only the ticked keys `allowed` holds (a recount took a row away). */
  function keep(allowed: ReadonlySet<string>): void {
    const kept = [...picked.value].filter((key) => allowed.has(key));
    if (kept.length !== picked.value.size) {
      picked.value = new Set(kept);
    }
  }

  return { picked, toggle, add, clear, keep };
});
