import { HUB_DOWNLOAD_ENDS, hubFileStateOf, mapPagedRows } from '../../shared/lib/index.ts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type {
  HubDetail,
  HubFile,
  HubList,
  HubRepo,
  LoraDownloadEvent,
  StudioEvent,
} from '@onart/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/vue-query';

/**
 * Writes one `loras.download` progress event into the loaded pages of the cached hub lists and the details as the file's state
 * (nothing is refetched for it) and the repo's own `download` as the event's `run`, the figure every surface says for the repo; a page and a list with no
 * row of this repo keep their identity, so nothing else is redrawn. A
 * cold query stays cold and a repo or file the cache does not have is left alone. The ends (`downloaded`, `failed`,
 * `cancelled`) are not patched here: `app/event-cache.ts` refetches for them.
 */
function patchLoraDownload(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: LoraDownloadEvent,
): void {
  const state = hubFileStateOf(event);
  if (state === null) {
    return;
  }
  const patch = (files: readonly HubFile[]): HubFile[] =>
    files.map((file) => (file.path === event.path ? { ...file, state } : file));
  queryClient.setQueriesData<InfiniteData<HubList>>(
    { queryKey: orpc.loras.hubList.key({ type: 'infinite' }) },
    (data) =>
      mapPagedRows<HubRepo, HubList>(data, (item) =>
        item.repo === event.repo
          ? {
              ...item,
              download: event.run,
              ...(item.files === undefined ? {} : { files: patch(item.files) }),
            }
          : item,
      ),
  );
  queryClient.setQueriesData<HubDetail>(
    { queryKey: orpc.loras.hubDetail.key({ type: 'query' }) },
    (detail) => (detail?.repo === event.repo ? { ...detail, files: patch(detail.files) } : detail),
  );
}

/** What `applyLoraEvent` hands the session's LoRA download facts to (`useLoraDownloadsStore()`). */
export interface LoraDownloadNotes {
  /** Takes one `loras.download` event in. */
  note: (event: LoraDownloadEvent) => void;
}

/**
 * Reads every model's hub lists, details and counts again: a download ended («Лише встановлені» counts follow the files on disk) or the
 * card changed (the files' fit marks).
 */
export function refetchLoraHub(queryClient: QueryClient, orpc: StudioQueries): void {
  void queryClient.invalidateQueries({ queryKey: orpc.loras.hubList.key() });
  void queryClient.invalidateQueries({ queryKey: orpc.loras.hubDetail.key() });
  void queryClient.invalidateQueries({ queryKey: orpc.loras.hubFacets.key() });
}

/**
 * Turns one `loras.download` or `loras.hub` event into query-cache work: progress is patched into the cached hub lists and
 * details as the file's state (`patchLoraDownload`) and goes to `notes` (failures, the «LoRA завантажено» signal); an end
 * invalidates the hub lists and details, and the catalog too once the file has arrived (it is in `loras.list` now); `loras.hub`
 * (the studio's background fill read more of the repos, or the list was refreshed) invalidates that model's list, counts and details.
 */
export function applyLoraEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  notes: LoraDownloadNotes | undefined,
): void {
  if (event.type === 'loras.hub') {
    const { model } = event.data;
    // The first list of a model starts the fill, which says so within milliseconds: a request already on its way is joined, not cancelled and sent again
    // (`cancelRefetch: false`); the fill's notice repeats every 2 s while it works, so what the join missed comes with the next one.
    const join = { cancelRefetch: false };
    void queryClient.invalidateQueries(
      { queryKey: orpc.loras.hubList.key({ input: { model } }) },
      join,
    );
    // the counts of the popover follow the rows the fill has read more of
    void queryClient.invalidateQueries(
      { queryKey: orpc.loras.hubFacets.key({ input: { model } }) },
      join,
    );
    void queryClient.invalidateQueries({
      queryKey: orpc.loras.hubDetail.key({ input: { model } }),
    });
    return;
  }
  if (event.type !== 'loras.download') {
    return;
  }
  notes?.note(event.data);
  patchLoraDownload(queryClient, orpc, event.data);
  if (HUB_DOWNLOAD_ENDS.has(event.data.state)) {
    refetchLoraHub(queryClient, orpc);
    if (event.data.state === 'downloaded') {
      void queryClient.invalidateQueries({ queryKey: orpc.loras.list.key() });
    }
  }
}
