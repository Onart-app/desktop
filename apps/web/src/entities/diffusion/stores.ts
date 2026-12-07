import { defineStore } from 'pinia';
import { ref } from 'vue';

import { DIFFUSION_CATALOG_FIELDS } from './fields.ts';
import { useSavedCatalog } from '../../shared/lib/index.ts';

import type { DiffusionSort } from '@onart/contracts';

/** Where the user's filters and the «Лише встановлені» toggle are remembered (a per-browser convenience; the catalog works without it). */
const FILTERS_KEY = 'onart.diffusion.filters';
/** Which card the section shows over its list: a model of the catalog (`id`) on its page, or none; a Hugging Face repo's page names its `repo` too (the studio opens it by it). */
type DiffusionCard = { id: string; repo?: string } | null;

/**
 * The «Моделі зображень» section's view state, kept for the session like `lastSection`: the sort, the search text, the wide search
 * (the text the studio was asked about over all of Hugging Face, or null), the filters and the «Лише встановлені» toggle (`installed`; both also
 * remembered in `onart.diffusion.filters`) and the open card.
 * `showWhole` is what a door does before it opens the section (the missing-files toast of a submit, «Знайти модель»): the toggle
 * off, no wide search, no card, so the model the user looks for is in sight.
 */
export const useDiffusionView = defineStore('diffusion-view', () => {
  const sort = ref<DiffusionSort>('popular');
  const search = ref('');
  const wide = ref<string | null>(null);
  const { filters, installed } = useSavedCatalog(FILTERS_KEY, DIFFUSION_CATALOG_FIELDS);
  const card = ref<DiffusionCard>(null);

  /** Shows the whole list: every model, no card. */
  function showWhole(): void {
    installed.value = false;
    wide.value = null;
    card.value = null;
  }

  return { sort, search, wide, filters, installed, card, showWhole };
});
