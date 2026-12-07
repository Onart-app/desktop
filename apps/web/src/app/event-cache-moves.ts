import type { StudioQueries } from '../shared/api/index.ts';
import type { StudioEvent } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/** Reads again what a finished move changed: `keys` are the groups of queries that are stale after it. */
const invalidateAll = (queryClient: QueryClient, keys: readonly (readonly unknown[])[]): void => {
  for (const queryKey of keys) {
    void queryClient.invalidateQueries({ queryKey });
  }
};

/**
 * The folder moves' events: their progress arrives as events (throttled by the studio) and is written into the status the section
 * reads, never refetched. The gallery's end makes new rows (every project's folder, a workspace's own place in the gallery, the
 * frames' files and the gallery in force are read again); the models' or engine's end brings the folders in force and their weights.
 */
export function patchMove(queryClient: QueryClient, orpc: StudioQueries, event: StudioEvent): void {
  if (event.type === 'gallery.move') {
    queryClient.setQueryData(orpc.gallery.status.key({ type: 'query' }), event.data);
    if (event.data.state === 'done') {
      invalidateAll(queryClient, [
        orpc.projects.key(),
        orpc.workspaces.key(),
        orpc.frames.key(),
        orpc.turns.key(),
        orpc.settings.key(),
        orpc.system.status.key(),
      ]);
    }
  } else if (event.type === 'folders.move') {
    queryClient.setQueryData(orpc.folders.status.key({ type: 'query' }), event.data);
    if (event.data.state === 'done') {
      invalidateAll(queryClient, [orpc.settings.key(), orpc.system.status.key()]);
    }
  }
}
