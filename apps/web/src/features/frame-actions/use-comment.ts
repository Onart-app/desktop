import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { applyFrameChanges, framesDetail, markedFrame } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { recordAct, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Frame, FrameId } from '@onart/contracts';

/** The row of a comment that was saved: added, changed, or (an empty text) deleted. */
function savedText(previous: string | null, text: string): string {
  if (text === '') {
    return w().web.features.frameActions.commentDeleted;
  }
  return previous === null
    ? w().web.features.frameActions.commentAdded
    : w().web.features.frameActions.commentChanged;
}

/**
 * The user's comment on a frame: `save` writes the text, `remove` deletes it with the toast
 * «Коментар видалено · Скасувати» (undo, not confirm: «Скасувати» writes the old text back). The answer
 * (`frames.comment` returns the frame) goes into the cached lists, the groups and the open frame at once, so the
 * tile's bubble and the field agree before `frame.updated` comes; a success shows itself, a failure is a toast.
 * Both are rows of the action history; a flip swaps (it reads the comment that stands on the card's main, writes the old text,
 * and its redo writes what it read), so a row of an older text never throws away a newer one. Call it in `setup`.
 */
export function useFrameComment() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();

  /** Writes `comment` (null deletes it) and draws the answer; the frame as it is now. A refusal is rethrown. */
  async function put(id: FrameId, comment: string | null): Promise<Frame> {
    const frame = await client.frames.comment({ id, comment });
    applyFrameChanges(queryClient, orpc, [frame]);
    // the answer is the frame that holds the comment: a version's comment lands on its card's main, so it is that one's record
    queryClient.setQueryData(
      orpc.frames.get.key({ input: { id: frame.id }, type: 'query' }),
      frame,
    );
    return frame;
  }

  /** `put`, with the failure told in a toast; undefined after a failure. */
  async function write(
    id: FrameId,
    comment: string | null,
    failure: string,
  ): Promise<Frame | undefined> {
    try {
      return await put(id, comment);
    } catch {
      showToast({ text: failure, failed: true });
      return undefined;
    }
  }

  /** The two sides of a row that replaced the comment `previous` on `id`. */
  function flips(id: FrameId, previous: string | null) {
    return swapFlips<string | null>(previous, {
      read: async () => (await markedFrame(client, id)).comment ?? null,
      write: async (comment) => {
        await put(id, comment);
      },
    });
  }

  return {
    /**
     * Sets the comment of `id` to `text` (trimmed by the studio; an empty text deletes it), which said `previous` before; a change is
     * a row of the history.
     */
    save: async (id: FrameId, text: string, previous: string | null | undefined): Promise<void> => {
      const was = previous?.trim() === '' ? null : (previous?.trim() ?? null);
      const saved = await write(id, text, w().web.features.frameActions.commentSaveFailed);
      if (saved !== undefined && text.trim() !== (was ?? '')) {
        recordAct({
          label: savedText(was, text.trim()),
          detail: framesDetail(queryClient, orpc, [id]),
          frames: [id],
          ...flips(id, was),
        });
      }
    },
    /** Deletes the comment of `id`, which said `previous`, and offers «Скасувати». */
    remove: async (id: FrameId, previous: string): Promise<void> => {
      const frame = await write(id, null, w().web.features.frameActions.commentDeleteFailed);
      if (frame !== undefined) {
        showToast({
          text: w().web.features.frameActions.commentDeleted,
          detail: framesDetail(queryClient, orpc, [id]),
          frames: [id],
          ...flips(id, previous),
        });
      }
    },
  };
}
