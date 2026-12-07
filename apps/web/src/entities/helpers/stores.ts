import { parseHelperId } from '@onart/contracts';
import { defineStore } from 'pinia';
import { ref } from 'vue';

import { useDownloadNotes, useSavedCatalog } from '../../shared/lib/index.ts';
import { HELPER_CATALOG_FIELDS } from './fields.ts';

import type { HelperDownloadEvent, HelperSort } from '@onart/contracts';

/** Where the user's filters and the «Лише встановлені» toggle are remembered (a per-browser convenience; the catalog works without it). */
const FILTERS_KEY = 'onart.helper-hub.filters';

/** A `helpers.download` event as the download notes read it: the row's id is its `repo` and its file under the kind's folder its `path` (the key of a failure is `fileKey(id, file)`). */
export type HelperNoted = HelperDownloadEvent & { repo: string; path: string };

/** The event the notes take for a `helpers.download` event. */
export const helperNoted = (event: HelperDownloadEvent): HelperNoted => ({
  ...event,
  repo: event.id,
  path: parseHelperId(event.id).file,
});

/** What `applyEvent` hands a helper download to (`useHelperDownloadsStore()`). */
export interface HelperDownloadNotes {
  /** Takes one `helpers.download` event in (`helperNoted`). */
  note: (event: HelperNoted) => void;
}

/**
 * What the session knows about helper downloads that a row cannot say (UI state): the last failure of each file by `fileKey(id, file)` (the studio only says «missing»
 * afterwards), cleared when the file is queued again. `app/event-cache.ts` feeds it every `helpers.download` event; a reload forgets it.
 */
export const useHelperDownloadsStore = defineStore('helper-downloads', () =>
  useDownloadNotes<HelperNoted>(() => false),
);

/**
 * The «Допоміжні моделі» section's view state, kept for the session: the sort, the search text, the filters and the «Лише встановлені» toggle (the last two also
 * remembered in `onart.helper-hub.filters`) and the open page's row id (null: the list).
 */
export const useHelperView = defineStore('helper-view', () => {
  const sort = ref<HelperSort>('recommended');
  const search = ref('');
  const { filters, installed } = useSavedCatalog(FILTERS_KEY, HELPER_CATALOG_FIELDS);
  const card = ref<string | null>(null);

  return { sort, search, filters, installed, card };
});
