import { HUB_DOWNLOAD_ENDS, hubFileStateOf, mapPagedRows } from '../../shared/lib/index.ts';
import { helperNoted } from './stores.ts';

import type { HelperDownloadNotes } from './stores.ts';
import type { StudioQueries } from '../../shared/api/index.ts';
import type {
  HelperDetail,
  HelperDownloadEvent,
  HelperList,
  HelperRow,
  StudioEvent,
} from '@onart/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/vue-query';

/**
 * Writes one `helpers.download` progress event into the cached helper lists (the catalog's pages and the cells' rows) and details as the
 * row's state; nothing is refetched for it, and a list with no row of this file keeps its identity, so nothing else is redrawn.
 * A cold query stays cold. The ends are not patched here: {@link applyHelperEvent} reads the lists again for them.
 */
function patchHelperDownload(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: HelperDownloadEvent,
): void {
  const state = hubFileStateOf(event);
  if (state === null) {
    return;
  }
  const change = (row: HelperRow): HelperRow => (row.id === event.id ? { ...row, state } : row);
  queryClient.setQueriesData<InfiniteData<HelperList>>(
    { queryKey: orpc.helpers.list.key({ type: 'infinite' }) },
    (data) => mapPagedRows<HelperRow, HelperList>(data, change),
  );
  queryClient.setQueriesData<HelperList>(
    { queryKey: orpc.helpers.list.key({ type: 'query' }) },
    (list) => {
      const items = list?.items.map(change);
      return list === undefined ||
        items === undefined ||
        items.every((row, at) => row === list.items[at])
        ? list
        : { ...list, items };
    },
  );
  queryClient.setQueriesData<HelperDetail>(
    { queryKey: orpc.helpers.detail.key({ type: 'query' }) },
    (detail) => (detail?.id === event.id ? { ...detail, state } : detail),
  );
}

/** Reads every helper list, detail and count again: a download ended, the lists were refilled or the folders changed. */
function refetchHelpers(queryClient: QueryClient, orpc: StudioQueries): void {
  void queryClient.invalidateQueries({ queryKey: orpc.helpers.key() });
}

/**
 * Turns one `helpers.download` or `helpers.hub` event into query-cache work, as the LoRA and LLM hubs do (`applyLoraEvent`): progress is
 * patched into the cached lists and details as the row's state and goes to `notes` (a failed file's reason); an end of a file and a
 * `helpers.hub` notice (a list refilled, a file installed or deleted) read the helper queries again.
 */
export function applyHelperEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  notes: HelperDownloadNotes | undefined,
): void {
  if (event.type === 'helpers.hub') {
    refetchHelpers(queryClient, orpc);
    return;
  }
  if (event.type !== 'helpers.download') {
    return;
  }
  notes?.note(helperNoted(event.data));
  patchHelperDownload(queryClient, orpc, event.data);
  if (HUB_DOWNLOAD_ENDS.has(event.data.state)) {
    refetchHelpers(queryClient, orpc);
  }
}
