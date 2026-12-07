import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { hasNewerVersion, isInstalling } from './update-view.ts';

import type { UpdateStatus } from '@onart/contracts';

/**
 * The studio's update state (`update.status`). `app/event-cache.ts` writes each `update.status` event into it, so a check that began or
 * ended (at start, daily, or by hand) arrives without a refetch.
 */
export function useUpdateStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.update.status.queryOptions());
}

/** Asks the release repository now (`update.check`) and writes the answer into the cached status. A failed check is a status, never a throw. */
export function useUpdateCheck() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  return async (): Promise<void> => {
    const status = await client.update.check();
    queryClient.setQueryData(orpc.update.status.key({ type: 'query' }), status);
  };
}

/**
 * «Оновити» (`update.apply`) and «Скасувати» (`update.cancel`): each writes the answered status into the cached one, so the row moves at
 * once; the `update.status` events carry the act on from there. A refusal reaches the caller (the row shows it as a toast).
 */
export function useUpdateAct() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const settle = (status: UpdateStatus): void => {
    queryClient.setQueryData(orpc.update.status.key({ type: 'query' }), status);
  };
  return {
    apply: async (): Promise<void> => {
      settle(await client.update.apply());
    },
    cancel: async (): Promise<void> => {
      settle(await client.update.cancel());
    },
  };
}

/** Whether a newer version stands (the settings entry's quiet dot); false while the status is cold. */
export function useUpdateDot() {
  const status = useUpdateStatus();
  return computed(() => hasNewerVersion(status.data.value));
}

/** Whether an update is under way (see `isInstalling`); false while the status is cold. */
export function useUpdateInstalling() {
  const status = useUpdateStatus();
  return computed(() => isInstalling(status.data.value));
}

/**
 * How many frames the studio holds (the one that runs and those that wait), for the update's waiting line: `system.status`'s queue, patched
 * live by `queue.status`. At least one while a frame holds the update (the queue may have emptied since the status was read).
 */
export function useQueuedFrames() {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.system.status.queryOptions());
  return computed(() => {
    const queue = status.data.value?.queue;
    return queue === undefined
      ? 0
      : (queue.running === null ? 0 : 1) + queue.queued + queue.waitingGpu + queue.waitingModel;
  });
}

/** The newer version that stands (the top bar's update button names it), or null while none does or the status is cold. */
export function useNewerVersion() {
  const status = useUpdateStatus();
  return computed(() => status.data.value?.available?.version ?? null);
}
