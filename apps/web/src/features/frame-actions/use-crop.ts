import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { framesDetail } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  conflictLine,
  DEAD_REASONS,
  errorCode,
  errorReason,
  refusalToast,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useRestoreFrames } from './api-actions.ts';
import { trashFlip } from './frame-refusal.ts';
import { useTrashCall } from './use-trash.ts';

import type { FrameId, FramesCropInput, FramesCropResult } from '@onart/contracts';

/** What the crop tool asks of the studio: the new frame's rectangle in the scaled picture's px, the scale, and a redraw of a picture enlarged past its pixels. */
export interface CropCall {
  readonly rect: FramesCropInput['rect'];
  readonly scale: number;
  readonly redraw?: boolean | undefined;
}

/** What «Кадрувати» says of the reason of its own the studio gave: no model draws the margin. */
const ownLine = (reason: string | null | undefined): string | null =>
  reason === 'no-area-mode' ? w().web.widgets.cPreview.crop.noGrow : null;

/** What «Кадрувати» says when the studio refused it: a conflict `conflictLine` words (a gallery on the move) or a reason of its own is an answer, a frame that is gone says so, any other failure is the plain line. */
function refusalToastOf(error: unknown) {
  const reason = errorReason(error);
  return refusalToast(
    ownLine(reason) ?? conflictLine(reason),
    errorCode(error) === 'NOT_FOUND' ? DEAD_REASONS.gone : w().common.cropFailed,
  );
}

/** The studio's input for a call: the scale and the redraw are left out where they are the defaults. */
const inputOf = (id: FrameId, call: CropCall): FramesCropInput => ({
  id,
  rect: call.rect,
  ...(call.scale === 1 ? {} : { scale: call.scale }),
  ...(call.redraw === true ? { redraw: true } : {}),
});

/**
 * «Кадрувати» through the studio (`frames.crop`): the frame's rectangle of the picture, scaled when asked, becomes a new frame beside it.
 * A cut or a plain resample is made at once (`{ kind: 'frame' }`): the lists follow the `frame.created` event, and the toast «Обрізано» with
 * «Скасувати» is one row of the history about the new frame: its undo trashes it and its redo restores it (`bringBack`), so the cut never
 * gets a second id. A margin to draw, or a redraw, is a queued job (`{ kind: 'job' }`): the toast says it is in the queue and the frame
 * comes when the job saves it. A refusal changes nothing and is one toast in its words. The answer says whether the studio took the act,
 * so the viewer leaves its tool only then. Call it in `setup`.
 */
export function useCropFrame(): (id: FrameId, call: CropCall) => Promise<boolean> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const { bringBack } = useRestoreFrames();
  const trashAgain = useTrashCall();

  /** The toast of a frame made at once. */
  function made(result: Extract<FramesCropResult, { kind: 'frame' }>, source: FrameId): void {
    const child = result.frame;
    showToast({
      text: w().common.cropped,
      frames: [child.id],
      detail: framesDetail(queryClient, orpc, [source]),
      undo: () => trashFlip(1, () => trashAgain([child.id])),
      redo: () => bringBack([child.id]),
    });
  }

  return async (id, call) => {
    let result: FramesCropResult;
    try {
      result = await client.frames.crop(inputOf(id, call));
    } catch (error) {
      showToast(refusalToastOf(error));
      return false;
    }
    if (result.kind === 'frame') {
      made(result, id);
    } else {
      showToast({ text: w().common.queued });
    }
    return true;
  };
}
