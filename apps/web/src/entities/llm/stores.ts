import { defineStore } from 'pinia';
import { ref } from 'vue';

import { useDownloadNotes, useSavedCatalog } from '../../shared/lib/index.ts';
import { LLM_CATALOG_FIELDS } from './fields.ts';

import type { HubSort } from './hub-view.ts';
import type { LlmDownloadEvent } from '@onart/contracts';

/**
 * What the session knows about model downloads that the card cannot say (UI state): the last failure of each file
 * (the studio only says «missing» afterwards), cleared when the file is queued again, and a signal for each MODEL file that
 * arrives (a projector alone is not «Модель завантажено»). `app/event-cache.ts` feeds it every `llm.download` event; a reload
 * forgets it.
 */
export const useLlmDownloadsStore = defineStore('llm-downloads', () =>
  useDownloadNotes<LlmDownloadEvent>((event) => event.role === 'model'),
);

/**
 * Whether the first run's assistant was asked for (UI state: only a press of it says so; the studio cannot tell that apart from any
 * other download of the same file). While it is, the app chooses that assistant the moment its file lands, whichever screen or window
 * is open (`app/starter-assistant-watch.ts`), and clears it. A reload forgets it.
 */
export const useStarterAsk = defineStore('llm-starter-ask', () => {
  const asked = ref(false);
  return { asked };
});

/** Where the user's filters and the «Лише встановлені» toggle are remembered (a per-browser convenience; the catalog works without it). */
const FILTERS_KEY = 'onart.llm-hub.filters';

/** Which page the section shows over its list: a Hugging Face repo (`repo`), a model the hub does not list or the other server's (`id`, `@external`), or none. */
type LlmCard =
  | { kind: 'repo'; repo: string; tune?: boolean }
  | { kind: 'model'; id: string; tab: 'overview' | 'params' }
  | null;

/**
 * The «Асистент» section's view state, kept for the session like `lastSection`: the sort, the search text, the filters and the «Лише встановлені» toggle (`installed`;
 * both also remembered in `onart.llm-hub.filters`), the wide search (the text the studio was asked about over all of Hugging Face, or null) and the open page.
 * No filters saved means the studio's own rest: «Підтримуються» (`{}`).
 */
export const useLlmView = defineStore('llm-view', () => {
  const sort = ref<HubSort>('recommended');
  const search = ref('');
  const { filters, installed } = useSavedCatalog(FILTERS_KEY, LLM_CATALOG_FIELDS);
  const wide = ref<string | null>(null);
  const card = ref<LlmCard>(null);

  return { sort, search, filters, installed, wide, card };
});
