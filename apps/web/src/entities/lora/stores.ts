import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

import {
  readFilters,
  readSavedCatalog,
  useDownloadNotes,
  useInstalledToggle,
  writeSavedCatalog,
} from '../../shared/lib/index.ts';
import { LORA_CATALOG_FIELDS, LORA_REST_FILTERS } from './fields.ts';

import type { HubSort } from './hub-view.ts';
import type { SavedCatalog } from '../../shared/lib/index.ts';
import type { Filters, HubRepo, LoraDownloadEvent } from '@onart/contracts';

/**
 * What the session knows about LoRA downloads that the hub detail cannot say (UI state): the last failure of
 * each file (the studio only says «missing» afterwards), cleared when the file is queued again, and a signal for each
 * file that arrives. `app/event-cache.ts` feeds it every `loras.download` event; a reload forgets it.
 */
export const useLoraDownloadsStore = defineStore('lora-downloads', () =>
  useDownloadNotes<LoraDownloadEvent>(() => true),
);

/** Where the user's filters are remembered (a per-browser convenience; the list works without it). */
const FILTERS_KEY = 'onart.lora-hub.filters';
/** Where the 18+ switch of before the filters was remembered. */
const ADULT_KEY = 'onart.lora-hub.adult';

/** The saved words of the old switch, with the two the first, two-state switch wrote. */
const SAVED_ADULT: Readonly<Record<string, string>> = {
  hide: 'hide',
  show: 'show',
  only: 'only',
  hidden: 'hide',
  shown: 'show',
};

/**
 * The choices as last saved; else what the old 18+ switch had; else the rest (`LORA_REST_FILTERS`: «Без 18+»).
 * A blocked storage or a damaged value gives the rest.
 */
function loadSaved(): SavedCatalog {
  const rest: SavedCatalog = { filters: LORA_REST_FILTERS };
  const saved = readSavedCatalog(FILTERS_KEY, LORA_CATALOG_FIELDS);
  if (saved !== null) {
    return saved;
  }
  try {
    const adult = SAVED_ADULT[localStorage.getItem(ADULT_KEY) ?? ''];
    return adult === undefined ? rest : { filters: readFilters(LORA_CATALOG_FIELDS, { adult }) };
  } catch {
    return rest;
  }
}

/**
 * The «LoRA» section's view state, kept for the session like `lastSection`: the model the list is about (null = the first with a hub), the sort,
 * the search, the wide search (the text the studio was asked about over all of Hugging Face, or null), the repo whose page is open and, for a file the hub does not know, the row it was opened from (`openLocal`: its page reads the file
 * from the catalog, the hub has no detail of it). `filters` and `installed`: the user's choice in the filter popover —
 * «Без 18+» and «Сумісні» at rest — and the filters remembered in `localStorage` (an empty choice is saved too: «all»
 * is a choice, not an absence); the «Лише встановлені» toggle is not remembered. The parameters panel's «Знайти LoRA» sets the model through `showHub` before it opens the section.
 */
export const useLoraHubView = defineStore('lora-hub-view', () => {
  const model = ref<string | null>(null);
  const sort = ref<HubSort>('popular');
  const search = ref('');
  const wide = ref<string | null>(null);
  const openRepo = ref<string | null>(null);
  const openLocal = ref<HubRepo | null>(null);
  const saved = loadSaved();
  const filters = ref<Filters>(saved.filters);
  // the «Лише встановлені» toggle lives with the other catalogs' in the one owner and is not remembered
  const installed = useInstalledToggle(FILTERS_KEY);

  watch(filters, () => {
    writeSavedCatalog(FILTERS_KEY, { filters: filters.value }, { keepEmpty: true });
  });

  /** Points the section at the list of `forModel`: every LoRA, no page open, no search. */
  function showHub(forModel: string): void {
    model.value = forModel;
    openRepo.value = null;
    openLocal.value = null;
    installed.value = false;
    search.value = '';
    wide.value = null;
  }

  return { model, sort, search, wide, openRepo, openLocal, filters, installed, showHub };
});
