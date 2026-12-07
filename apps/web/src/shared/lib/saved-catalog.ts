import { computed, ref, watch } from 'vue';

import { readFilters } from './catalog-query.ts';
import { useCatalogToggles } from './catalog-toggles.ts';

import type { CatalogField } from './catalog-query.ts';
import type { Filters } from '@onart/contracts';
import type { WritableComputedRef } from 'vue';

/** What a catalog remembers in this browser: the filter popover's choice. The «Лише встановлені» toggle is never saved. */
export interface SavedCatalog {
  filters: Filters;
}
/** The toggle of the catalog saved under `key`, a ref into the owner. */
export function useInstalledToggle(key: string): WritableComputedRef<boolean> {
  const toggles = useCatalogToggles();
  return computed({
    get: () => toggles.isOn(key),
    set: (on) => {
      toggles.set(key, on);
    },
  });
}

/**
 * The choices saved under `key` (unknown field ids and values of the wrong kind dropped, `readFilters`), or null when nothing is saved, the value is
 * damaged or the storage is blocked: the catalog then rests at its own defaults (a per-browser convenience; the list works without it).
 * An `installed` an older version stored is ignored.
 */
export function readSavedCatalog(
  key: string,
  fields: readonly CatalogField[],
): SavedCatalog | null {
  try {
    const text = localStorage.getItem(key);
    if (text === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(text);
    return { filters: readFilters(fields, parsed) };
  } catch {
    return null;
  }
}

/**
 * Saves `saved` under `key`: the filters' keys. Every choice at its default leaves no key, unless the catalog rests at a non-neutral default
 * (`keepEmpty`: an empty choice is a choice there, not an absence). A blocked storage keeps the choices for the session. Whatever else the key held
 * (an old `installed`) leaves with this write.
 */
export function writeSavedCatalog(
  key: string,
  saved: SavedCatalog,
  { keepEmpty = false }: { keepEmpty?: boolean } = {},
): void {
  try {
    if (!keepEmpty && Object.keys(saved.filters).length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(saved.filters));
    }
  } catch {
    // a blocked storage: the choices last for the session
  }
}

/**
 * The remembered choices of a catalog's view store: `filters` starts from what `key` holds (else every field at its default) and is
 * written back, with `writeSavedCatalog`, as it changes; `installed` is the catalog's ref into `useCatalogToggles` and is not remembered.
 * «Моделі зображень» and «Асистент» rest at the defaults; «LoRA» has its own rest and keeps its own store.
 */
export function useSavedCatalog(key: string, fields: readonly CatalogField[]) {
  const saved = readSavedCatalog(key, fields) ?? { filters: {} };
  const filters = ref<Filters>(saved.filters);
  const installed = useInstalledToggle(key);
  watch(filters, () => {
    writeSavedCatalog(key, { filters: filters.value });
  });
  return { filters, installed };
}
