import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { ActiveDownload } from '@onart/contracts';

/**
 * Every file on the studio's download chain now (`models.downloads`): the first answer is the list for the first paint,
 * and `app/event-cache.ts` patches the three `*.download` events into it, so it needs no refetch of its own; a reconnect refetches.
 * `data` is undefined until the studio answered.
 */
export function useActiveDownloads() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.models.downloads.queryOptions());
}

/**
 * The files of the image model `modelId` that are on the download chain now (queued or running), each with its received and total bytes;
 * empty while none is, or when the model is not given. Both the «Модель» cell and the «Згенерувати» tooltip read it, so they answer alike.
 */
export function useModelDownloads(modelId: () => string | undefined) {
  const downloads = useActiveDownloads();
  return computed(() => {
    const id = modelId();
    return id === undefined
      ? []
      : (downloads.data.value?.downloads ?? []).filter(
          (file): file is Extract<ActiveDownload, { catalog: 'models' }> =>
            file.catalog === 'models' && file.target === id,
        );
  });
}
