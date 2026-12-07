import { applyHelperEvent } from '../entities/helpers/index.ts';
import { applyLlmEvent } from '../entities/llm/index.ts';
import { applyLoraEvent } from '../entities/lora/index.ts';

import type { HelperDownloadNotes } from '../entities/helpers/index.ts';
import type { LlmDownloadNotes } from '../entities/llm/index.ts';
import type { LoraDownloadNotes } from '../entities/lora/index.ts';
import type { StudioQueries } from '../shared/api/index.ts';
import type { StudioEvent } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

const LORA_EVENTS: ReadonlySet<string> = new Set(['loras.download', 'loras.hub']);
const LLM_EVENTS: ReadonlySet<string> = new Set(['llm.server', 'llm.download', 'llm.hub']);
const HELPER_EVENTS: ReadonlySet<string> = new Set(['helpers.download', 'helpers.hub']);

/** The session's own listeners of the three hubs' download events (`useLoraDownloadsStore()`, `useLlmDownloadsStore()`, `useHelperDownloadsStore()`). */
export interface HubListeners {
  /** The LoRA downloads' facts. */
  loras?: LoraDownloadNotes | undefined;
  /** The model downloads' facts. */
  llm?: LlmDownloadNotes | undefined;
  /** The helper-model downloads' facts: a failed file's reason. */
  helpers?: HelperDownloadNotes | undefined;
}

/**
 * The events of the catalogs that have a hub: progress patches the hub's cached lists and cards in place, an end or a refilled list
 * refetches them (`entities/lora`, `entities/llm`, `entities/helpers`, one mechanic each); true when the event was one of theirs.
 */
export function applyHubEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  listeners: HubListeners,
): boolean {
  if (LORA_EVENTS.has(event.type)) {
    applyLoraEvent(queryClient, orpc, event, listeners.loras);
  } else if (LLM_EVENTS.has(event.type)) {
    applyLlmEvent(queryClient, orpc, event, listeners.llm);
  } else if (HELPER_EVENTS.has(event.type)) {
    applyHelperEvent(queryClient, orpc, event, listeners.helpers);
  } else {
    return false;
  }
  return true;
}
