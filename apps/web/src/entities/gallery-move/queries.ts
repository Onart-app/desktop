import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { FolderMoveKind } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * Where the gallery move stands (`gallery.status`). `app/event-cache.ts` writes every `gallery.move` event
 * into it, so the copy's progress arrives without a refetch. The «Теки» section draws it and `app/gallery-watch.ts`
 * watches it for the end of a move.
 */
export function useGalleryStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.gallery.status.queryOptions());
}

/**
 * Where the move of the models or engine folder stands (`folders.status`). `app/event-cache.ts` writes every `folders.move` event
 * into it. The answer names the folder it is about (`kind`): it is the gallery's while neither of the others moved since the
 * studio started.
 */
export function useFolderStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.folders.status.queryOptions());
}

/** A move the user is thinking of: which folder and where to. */
export interface MoveTarget {
  kind: FolderMoveKind;
  to: string;
}

/**
 * What a move of a folder to `to` would weigh and the room on that drive (`folders.room`; the engine's weight is an estimate), asked
 * only while the move ask is open (`target` is `null` otherwise). A figure the studio cannot tell is `null`; a failed call is no
 * answer at all, and the ask falls back to the count of projects (the gallery's) or to no size.
 */
export function useFolderRoom(target: MaybeRefOrGetter<MoveTarget | null>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.folders.room.queryOptions({
      input: computed(() => {
        const now = toValue(target);
        return { kind: now?.kind ?? 'gallery', to: now?.to ?? '' };
      }),
      enabled: computed(() => toValue(target) !== null),
      retry: false,
    }),
  );
}

/**
 * Whether the gallery is moving to another drive right now (`gallery.status`, kept current by the `gallery.move` events). The studio
 * refuses every write to a frame meanwhile (`CONFLICT`, reason `moving`), so each door of such an act reads this first and offers none.
 * Call it in `setup`.
 */
export function useGalleryMoving() {
  const status = useGalleryStatus();
  return computed(() => status.data.value?.state === 'moving');
}
