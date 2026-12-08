import { activeOfEvent, downloadKey } from './downloads-model.ts';

import type { DownloadFeed } from './downloads-model.ts';
import type { StudioQueries } from '../../shared/api/index.ts';
import type { ActiveDownload, ActiveDownloads } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/** A file whose catalog row names it by a `title` the event does not carry: a LoRA, a GGUF, a helper model. */
const isTitled = (
  file: ActiveDownload,
): file is Extract<ActiveDownload, { catalog: 'loras' | 'llm' | 'helpers' }> =>
  file.catalog === 'loras' || file.catalog === 'llm' || file.catalog === 'helpers';

/** The event's file with the names the cached row already has (a model's `modelName`; another file's `title`, and a LoRA's `modelName`): the event does not carry them. */
const keepName = (cached: ActiveDownload | undefined, file: ActiveDownload): ActiveDownload => {
  if (cached?.catalog === 'models' && file.catalog === 'models') {
    return cached.modelName === undefined ? file : { ...file, modelName: cached.modelName };
  }
  if (cached !== undefined && isTitled(cached) && isTitled(file)) {
    const modelName = 'modelName' in cached ? cached.modelName : undefined;
    return {
      ...file,
      ...(cached.title === undefined ? {} : { title: cached.title }),
      ...(modelName === undefined || file.catalog === 'helpers' ? {} : { modelName }),
    };
  }
  return file;
};

/** Whether `file` has no name yet: a catalog model's `modelName`, a LoRA's, a GGUF's or a helper model's `title`; an act's file is named by its label. */
const lacksName = (file: ActiveDownload): boolean => {
  if (file.catalog === 'models') {
    return file.modelName === undefined;
  }
  return isTitled(file) && file.title === undefined;
};

/** Whether `file` joins a warm list without its name (a file already listed keeps its name, `keepName`). */
const joinsWithoutName = (
  queryClient: QueryClient,
  orpc: StudioQueries,
  key: string,
  file: ActiveDownload | null,
): boolean => {
  const cached = queryClient.getQueryData<ActiveDownloads>(
    orpc.models.downloads.key({ type: 'query' }),
  );
  return (
    file !== null &&
    lacksName(file) &&
    cached !== undefined &&
    !cached.downloads.some((one) => downloadKey(one) === key)
  );
};

/** How long events that ask for the same read are gathered into one: a mass cancel or a batch queue is one disk scan. */
const READ_GATHER_MS = 100;

/** The wait before the read that brings the names of a file that just joined: its row reads by its id until then, so only the events of one tick are gathered. */
const NAMES_GATHER_MS = 0;

/** The reads (by query key) each client has waiting. */
const readsWaiting = new WeakMap<QueryClient, Set<string>>();

/** Invalidates the query of `queryKey` once however many events ask within `gatherMs`; the read comes after the burst. */
const readOnce = (
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  gatherMs = READ_GATHER_MS,
): void => {
  const id = JSON.stringify([queryKey, gatherMs]);
  const waiting = readsWaiting.get(queryClient) ?? new Set<string>();
  readsWaiting.set(queryClient, waiting);
  if (waiting.has(id)) {
    return;
  }
  waiting.add(id);
  setTimeout(() => {
    waiting.delete(id);
    void queryClient.invalidateQueries({ queryKey });
  }, gatherMs);
};

/**
 * Writes one download event into the cached `models.downloads`: a file that waits or runs takes its place in the
 * list (a new one at the end, where the chain puts it), a file that ended leaves it and the list is read again (once for a burst), so a file whose end
 * came between the studio's answer and the event cannot stay. A cold query stays cold: its first answer is the truth.
 */
export function patchDownloads(
  queryClient: QueryClient,
  orpc: StudioQueries,
  feed: DownloadFeed,
): void {
  const key = downloadKey(feed);
  const file = activeOfEvent(feed);
  const joinsNameless = joinsWithoutName(queryClient, orpc, key, file);
  queryClient.setQueryData<ActiveDownloads>(
    orpc.models.downloads.key({ type: 'query' }),
    (cached) => {
      if (cached === undefined) {
        return undefined;
      }
      const at = cached.downloads.findIndex((one) => downloadKey(one) === key);
      if (file === null) {
        return at < 0 ? cached : { downloads: cached.downloads.filter((_, i) => i !== at) };
      }
      return {
        downloads:
          at < 0
            ? [...cached.downloads, file]
            : cached.downloads.map((one, i) => (i === at ? keepName(one, file) : one)),
      };
    },
  );
  if (file === null) {
    readOnce(queryClient, orpc.models.downloads.key());
  } else if (joinsNameless) {
    // the event does not carry the name: the row reads by its fallback until the next answer brings it (the studio names every file it queues)
    readOnce(queryClient, orpc.models.downloads.key(), NAMES_GATHER_MS);
  }
  // a file that joins, fails, is stopped or lands changes what ended without its file (read once for a burst); a progress tick does not
  if (feed.event.state !== 'downloading') {
    readOnce(queryClient, orpc.models.endedDownloads.key());
  }
}
