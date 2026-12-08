import { useQuery, useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type { StudioEvent, TransferStatus } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/**
 * Where the gallery's export or import stands (`transfer.status`): read once, then kept by the `transfer.status` events the studio
 * sends as it moves on and when it ends (`followTransfer`), and by the answer of a call that starts or stops one (`noteTransfer`). It
 * is the PC's own (`enabled` is false on another device, which is refused it). Call it in `setup`.
 */
export function useTransferStatus(enabled: () => boolean) {
  const { orpc } = useStudioApi();
  return useQuery(orpc.transfer.status.queryOptions({ enabled }));
}

/** What the gallery would export: every workspace with its frames and bytes (`transfer.galleryContents`), asked on the PC only. */
export function useTransferContents(enabled: () => boolean) {
  const { orpc } = useStudioApi();
  return useQuery(orpc.transfer.galleryContents.queryOptions({ enabled }));
}

/** Writes the status a transfer call answered into the cache, so the row shows it at once. */
export function useNoteTransfer(): (status: TransferStatus) => void {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  return (status) => {
    queryClient.setQueryData(orpc.transfer.status.key({ type: 'query' }), status);
  };
}

/**
 * One `transfer.status` event: the status is written into the cache (a cold one too, so a block opened later starts from it), and an
 * import that ended well reads again what it added to (the workspaces, projects, frames, collections, boards and what the gallery would
 * export; the disk it takes follows the studio's own `storage.changed`), whether or not the block is open.
 */
export function followTransfer(
  queryClient: QueryClient,
  orpc: StudioQueries,
  status: TransferStatus,
): void {
  queryClient.setQueryData(orpc.transfer.status.key({ type: 'query' }), status);
  if (status.state !== 'done' || status.act !== 'import') {
    return;
  }
  for (const queryKey of [
    orpc.workspaces.key(),
    orpc.projects.key(),
    orpc.frames.key(),
    orpc.collections.key(),
    orpc.board.key(),
    orpc.transfer.galleryContents.key(),
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** One event of a file the studio writes: the gallery's export or import (`followTransfer`), or the support report, whose status is written as it stands. */
export function followFileAct(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: Extract<StudioEvent, { type: 'transfer.status' | 'report.status' }>,
): void {
  if (event.type === 'transfer.status') {
    followTransfer(queryClient, orpc, event.data);
  } else {
    queryClient.setQueryData(orpc.report.status.key({ type: 'query' }), event.data);
  }
}
