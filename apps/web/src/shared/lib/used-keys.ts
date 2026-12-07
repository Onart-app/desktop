import { defineStore, getActivePinia } from 'pinia';
import { computed, shallowRef } from 'vue';

import type { ComputedRef } from 'vue';

/** Where the ids of the shortcuts already pressed are remembered (a per-browser convenience; the sheet works without it). */
const STORAGE_KEY = 'onart.keys-used';

/** The ids saved earlier; a blocked storage or a damaged value gives none. */
function load(): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * The shortcuts pressed so far in this browser, by their ids in `SHORTCUTS`: the keys window marks them. The page's store (a test's
 * own page starts with none), filled by `noteKeyUsed` where a scope's handler acts on a press.
 */
const useKeysUsedStore = defineStore('keys-used', () => {
  const used = shallowRef<ReadonlySet<string>>(load());

  function note(id: string): void {
    if (used.value.has(id)) {
      return;
    }
    used.value = new Set([...used.value, id]);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...used.value]));
    } catch {
      // a blocked storage only forgets the marks at the next visit
    }
  }

  return { used, note };
});

/** The shortcuts pressed so far in this browser (their ids); call it in `setup`. */
export function useKeysUsed(): ComputedRef<ReadonlySet<string>> {
  const store = useKeysUsedStore();
  return computed(() => store.used);
}

/**
 * Remembers that the shortcut `id` was pressed. Call it where a scope's handler acts on the press, never from a probe that only asks
 * whether a key is somebody's. With no page (a pure test of a key function) it notes nothing.
 */
export function noteKeyUsed(id: string): void {
  if (getActivePinia() !== undefined) {
    useKeysUsedStore().note(id);
  }
}
