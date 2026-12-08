import { HUB_DOWNLOAD_ENDS, hubFileStateOf, mapPagedRows } from '../../shared/lib/index.ts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type {
  LlmDownloadEvent,
  LlmHubDetail,
  LlmHubFile,
  LlmHubList,
  LlmHubRepo,
  StudioEvent,
} from '@onart/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/vue-query';

/**
 * Writes one `llm.download` progress event into the loaded pages of the cached hub lists and the cards as the file's state (nothing is
 * refetched for it) and the repo's own `download` as the event's `run`, the figure every surface says for the repo; a page and a list with no row of
 * this repo keep their identity, so nothing else is redrawn. A cold query
 * stays cold and a repo or file the cache does not have is left alone. The ends (`downloaded`, `failed`, `cancelled`)
 * are not patched here: `applyLlmEvent` refetches for them.
 */
function patchLlmDownload(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: LlmDownloadEvent,
): void {
  const state = hubFileStateOf(event);
  if (state === null) {
    return;
  }
  const patch = (file: LlmHubFile): LlmHubFile =>
    file.path === event.path ? { ...file, state } : file;
  queryClient.setQueriesData<InfiniteData<LlmHubList>>(
    { queryKey: orpc.llm.hubList.key({ type: 'infinite' }) },
    (data) =>
      mapPagedRows<LlmHubRepo, LlmHubList>(data, (item) =>
        item.repo === event.repo
          ? {
              ...item,
              download: event.run,
              ...(item.recommended === undefined ? {} : { recommended: patch(item.recommended) }),
            }
          : item,
      ),
  );
  queryClient.setQueriesData<LlmHubDetail>(
    { queryKey: orpc.llm.hubDetail.key({ type: 'query' }) },
    (detail) =>
      detail?.repo === event.repo
        ? {
            ...detail,
            recommended: detail.recommended === undefined ? undefined : patch(detail.recommended),
            quants: detail.quants.map(patch),
            projectors: detail.projectors.map(patch),
          }
        : detail,
  );
}

/** What `applyLlmEvent` hands the session's download facts to (`useLlmDownloadsStore()`). */
export interface LlmDownloadNotes {
  /** Takes one `llm.download` event in. */
  note: (event: LlmDownloadEvent) => void;
}

/** Reads the hub lists, their counts and the cards again: a download ended, the background fill read more, or the card changed (the fit marks). */
export const refetchLlmHub = (queryClient: QueryClient, orpc: StudioQueries): void => {
  void queryClient.invalidateQueries({ queryKey: orpc.llm.hubList.key() });
  // the counts of the popover follow the rows
  void queryClient.invalidateQueries({ queryKey: orpc.llm.hubFacets.key() });
  void queryClient.invalidateQueries({ queryKey: orpc.llm.hubDetail.key() });
};

/**
 * Turns one `llm.server`, `llm.download` or `llm.hub` event into query-cache work: the server's state is written into
 * `llm.server`; a download's progress is patched into the cached hub lists and cards as the file's state and goes to `notes`
 * (failures, the «Модель завантажено» signal); an end refetches the hub and, once the file has arrived, the installed models;
 * `llm.hub` (the background fill read more of the repos, or the models on disk changed) refetches the list and the cards or the
 * installed models. The list is an infinite query, so a refetch asks again for just the pages already loaded: never the whole catalog.
 */
export function applyLlmEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  notes: LlmDownloadNotes | undefined,
): void {
  if (event.type === 'llm.server') {
    queryClient.setQueryData(orpc.llm.server.key({ type: 'query' }), event.data);
  } else if (event.type === 'llm.hub') {
    if (event.data.what === 'installed') {
      void queryClient.invalidateQueries({ queryKey: orpc.llm.installed.key() });
    }
    refetchLlmHub(queryClient, orpc);
  } else if (event.type === 'llm.download') {
    notes?.note(event.data);
    patchLlmDownload(queryClient, orpc, event.data);
    if (HUB_DOWNLOAD_ENDS.has(event.data.state)) {
      refetchLlmHub(queryClient, orpc);
      if (event.data.state === 'downloaded') {
        void queryClient.invalidateQueries({ queryKey: orpc.llm.installed.key() });
      }
    }
  }
}
