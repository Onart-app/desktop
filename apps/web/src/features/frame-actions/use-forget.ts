import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { invalidateFrames } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  chunks,
  conflictLine,
  errorReason,
  refusalToast,
  useActStore,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';

/**
 * Ends the rows of frames whose files lie on a drive that is not there (a drive gone for good), and leaves the files where they are:
 * `frames.purge` with `forget`. The tiles leave the gallery and the history rows about the frames go dead. Call it in `setup`.
 */
function useForgetFrames(): (ids: readonly FrameId[]) => Promise<void> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const acts = useActStore();
  return async (ids) => {
    const gone: FrameId[] = [];
    try {
      // the contract caps a call at 500 ids
      for (const part of chunks(ids)) {
        gone.push(...(await client.frames.purge({ ids: [...part], forget: true })).ids);
      }
    } finally {
      acts.framesGone(gone);
    }
    await invalidateFrames(queryClient, orpc);
  };
}

/**
 * The toast of a delete the studio refused because the frames' drive is not there: `text` says so, and «Видалити лише записи» ends the
 * frames' rows (`ids`) and leaves their files; `after` runs after it (a project's delete is tried again). A refusal says its reason
 * (a file on a drive that is there, a move that waits), any other failure the plain line. Call it in `setup`.
 */
export function useForgetOffer(): (
  text: string,
  ids: readonly FrameId[],
  after?: () => Promise<void>,
) => void {
  const forget = useForgetFrames();
  return (text, ids, after) => {
    showToast({
      text,
      action: {
        label: w().web.shared.lib.conflictLines.forgetOnly,
        run: () => {
          void forget(ids)
            .then(after)
            .catch((error: unknown) => {
              showToast(refusalToast(conflictLine(errorReason(error)), w().common.deleteFailed));
            });
        },
      },
    });
  };
}
