import { useQuery } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';

/**
 * The studio's settings (`settings.get`: the LLM server, later the network and the rest; secrets never
 * come back, the LLM key shows as `apiKeySet`). `settings.changed` makes it stale, so every section follows
 * a change made anywhere (another tab, the CLI).
 */
export function useSettings() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.settings.get.queryOptions());
}

/**
 * The gallery, models and engine folders at rest (`settings.folders`): the bytes under each and the free room on its drive. The
 * studio weighs a folder in the background and says so with `settings.changed` when a figure is ready, so the query is read again
 * with the settings.
 */
export function useFoldersStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.settings.folders.queryOptions());
}
