import { computed, toValue } from 'vue';

import { useFramesInUse } from '../../entities/frame/index.ts';
import { useGalleryMoving } from '../../entities/gallery-move/index.ts';
import { holdOf } from './frame-hold.ts';

import type { FrameId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';
import type { FrameHold } from './frame-hold.ts';

/**
 * A function that says what holds `ids` now (`FrameHold`), or null: the gallery moves, or a job reads one of the frames (the studio
 * refuses the whole call then). Read it inside a computed or a template, so the view follows. For a view that asks about
 * frames one by one (the card's history); one list of frames is {@link useFrameHold}. Call it in `setup`.
 */
export function useFrameHolds(): (ids: readonly FrameId[]) => FrameHold | null {
  const moving = useGalleryMoving();
  const reading = useFramesInUse();
  return (ids) => holdOf({ moving: moving.value, inUse: ids.some((id) => reading.value.has(id)) });
}

/**
 * What holds `ids` now (`FrameHold`), or null. The menus hide the acts the hold blocks and the viewer's row disables them with its
 * words; the press still meets the studio's own refusal, since this reading is a moment old. Call it in `setup`.
 */
export function useFrameHold(ids: MaybeRefOrGetter<readonly FrameId[]>) {
  const holds = useFrameHolds();
  return computed<FrameHold | null>(() => holds(toValue(ids)));
}
