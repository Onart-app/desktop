import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { framesDetail } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  chunks,
  conflictLine,
  DEAD_REASONS,
  errorCode,
  errorReason,
  refusalToast,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { trashFlip } from './frame-refusal.ts';
import { useTrashCall } from './use-trash.ts';

import type { FrameId } from '@onart/contracts';

/** What «Дублювати» says when the studio refused it: a conflict `conflictLine` words (a drive that is gone, a gallery on the move) is an answer, a frame that is gone or the plain line a failure. */
function refusalToastOf(error: unknown) {
  return refusalToast(
    conflictLine(errorReason(error)),
    errorCode(error) === 'NOT_FOUND' ? DEAD_REASONS.gone : w().common.duplicateFailed,
  );
}

/** The toast of `made` copies: «Кадр продубльовано», «Продубльовано: 3», and, when a later call failed (`asked` frames), «Продубльовано: 2 з 3». */
function duplicatedText(made: number, asked: number): string {
  if (made < asked) {
    return w().web.features.frameActions.duplicatedOf(made, asked);
  }
  return made === 1 ? w().common.duplicated : w().web.features.frameActions.duplicated(made);
}

/**
 * «Дублювати» through the studio (`frames.duplicate`): each frame gets a copy beside it, and the lists follow the `frame.created`
 * events. One toast with «Скасувати» is one row of the history about the copies: its undo trashes them and its redo restores them
 * (`bringBack`, the restore the owner already has), so no copy ever gets a second id. A refusal changes nothing and is one toast in its
 * words; a batch is sent in calls of the most the studio takes, and when a later call fails the copies already made are kept and the
 * toast counts them. Call it in `setup`.
 */
export function useDuplicateFrames(
  bringBack: (ids: readonly FrameId[]) => Promise<void>,
): (ids: readonly FrameId[]) => Promise<void> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const trashAgain = useTrashCall();

  return async (ids) => {
    const detail = framesDetail(queryClient, orpc, ids);
    const copies: FrameId[] = [];
    let failure: unknown;
    try {
      for (const part of chunks(ids)) {
        const made = await client.frames.duplicate({ ids: part });
        copies.push(...made.items.map((frame) => frame.id));
      }
    } catch (error) {
      failure = error;
    }
    if (copies.length === 0) {
      if (failure !== undefined) {
        showToast(refusalToastOf(failure));
      }
      return;
    }
    showToast({
      text: duplicatedText(copies.length, failure === undefined ? copies.length : ids.length),
      frames: copies,
      detail,
      undo: () => trashFlip(copies.length, () => trashAgain(copies)),
      redo: () => bringBack(copies),
    });
  };
}
