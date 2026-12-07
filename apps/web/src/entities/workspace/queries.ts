import { useQuery } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';

/**
 * The workspaces of the studio (`workspaces.list`), kept live by `workspace.changed`; the anonymous session is in
 * the list for the user's own client, so a consumer takes `normalWorkspaces` of it.
 */
export function useWorkspaces() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.workspaces.list.queryOptions());
}

/**
 * The Material Symbols the look picker offers beyond the project's own icons (`looks.materialIcons`): fetched when `enabled` (the picker
 * is open), never on its own, and never again once it has arrived (the studio keeps it 30 days). A studio that is offline with no kept list
 * answers `CONFLICT`: the query is in error and the picker says Material is internet-only; it asks again the next time the picker opens.
 */
export function useMaterialIcons(enabled: () => boolean) {
  const { orpc } = useStudioApi();
  return useQuery({
    ...orpc.looks.materialIcons.queryOptions(),
    enabled,
    staleTime: Infinity,
    retry: false,
    // thousands of rows the page only reads: no deep proxy over them
    shallow: true,
  });
}
