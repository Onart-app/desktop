import { useQuery } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';

/**
 * What takes the disk (`storage.usage`): the studio's last count, read from its snapshot and never from a walk. `storage.changed` refetches it
 * (`app/event-cache.ts`), so nothing here polls. `data` is undefined until the studio answered; `data.measuredAt` null means the first count is not done.
 */
export function useStorageUsage() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.storage.usage.queryOptions());
}
