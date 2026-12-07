import { computed, watch } from 'vue';

import { useFrameRecords } from '../../entities/frame/index.ts';
import { useDraftStore } from './draft-store.ts';

import type { FrameRecord } from '../../entities/frame/index.ts';
import type { DraftRef } from './draft-logic.ts';
import type { ProjectId } from '@onart/contracts';
import type { Ref } from 'vue';

/** A frame gone for good: purged, or no longer known (its project was deleted). A read that failed or is under way says neither. */
const isGone = (record: FrameRecord | undefined): boolean =>
  record !== undefined && (record.unknown || record.frame?.status === 'purged');

/**
 * The record of every gallery frame in the draft (the base too), by id. A reference whose frame is gone for good leaves the draft
 * in one act, as one removed by hand does, with no toast; a trashed frame stays, and so does a live frame of another project.
 * Several callers read the same queries.
 */
export function useRefRecords(): Readonly<Ref<ReadonlyMap<string, FrameRecord>>> {
  const draft = useDraftStore();
  const records = useFrameRecords(computed(() => draft.refs.map((entry) => entry.id)));
  const goneIds = computed(() =>
    [...records.value].flatMap(([id, record]) => (isGone(record) ? [id] : [])),
  );
  watch(
    goneIds,
    (lost) => {
      // each caller of this hook sees the same frames: only what is still in the draft is removed
      const present = lost.filter((id) => draft.refs.some((entry) => entry.id === id));
      if (present.length > 0) {
        draft.removeRefs(present);
      }
    },
    { immediate: true },
  );
  return records;
}

/**
 * The project an edit is sized in, or null while there is nothing to ask: `scoped` is the view's own project; with none (the
 * favourites, a collection, the trash) it is the first reference's own, from its record (none for an imported file, or while the
 * record is read). Nothing to ask either when a reference is gone (it leaves the draft at once) or is a picture of the session left
 * behind (`leftBehind`: the studio refuses it, and it is dropped from the draft).
 */
export function sizeProject(
  scoped: ProjectId | null,
  used: readonly DraftRef[],
  records: ReadonlyMap<string, FrameRecord>,
  leftBehind: boolean,
): ProjectId | null {
  if (used.some((entry) => isGone(records.get(entry.id)))) {
    return null;
  }
  if (leftBehind && used.some((entry) => entry.session === true)) {
    return null;
  }
  return scoped ?? records.get(used[0]?.id ?? '')?.frame?.projectId ?? null;
}
