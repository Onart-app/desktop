import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { invalidateFrames, useFrameStore, VERSION_WORDS } from '../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { isNotFound, useStudioApi } from '../../shared/api/index.ts';
import { DEAD_REASONS, framesWord, useActStore } from '../../shared/lib/index.ts';
import { DISCARD_GRACE_MS, showToast, toastAct } from '../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';

/** The toast of a delete in the session: «Кадр видалено», «3 кадри видалено». */
function discardedText(count: number): string {
  return w().web.features.frameActions.deleted(framesWord(count));
}

/**
 * «Видалити» in the anonymous session: the frames leave every view at once (`useFrameStore().hide`) and the toast offers
 * «Скасувати», which puts them back; when its grace (`DISCARD_GRACE_MS`, longer than the toast) runs out, `frames.purge` deletes their files and nothing reaches a trash; until then the journal row and Ctrl+Z undo it.
 * A refused purge brings the frames back with a toast. When the session ended before the grace did, its end deleted the files already:
 * nothing is purged and nothing is said (the studio is asked whether it lives; the phone's guard would refuse the late call with a
 * word of its own). Call it in `setup`.
 */
export function useDiscardFrames(): (
  ids: readonly FrameId[],
  options?: { versionOnly?: boolean },
) => void {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const store = useFrameStore();

  /** Whether the session still lives; an unanswered question counts as yes (the purge then speaks for itself). */
  async function sessionLives(): Promise<boolean> {
    try {
      return (await client.anonymous.status()).active;
    } catch {
      return true;
    }
  }

  /** The toast went: deletes the files, then lets the lists speak for the frames again. */
  async function purge(ids: readonly FrameId[], versionOnly: boolean): Promise<void> {
    try {
      if (await sessionLives()) {
        await client.frames.purge({ ids: [...ids], ...(versionOnly ? { versionOnly } : {}) });
      }
      await invalidateFrames(queryClient, orpc);
    } catch (error) {
      if (!isNotFound(error) && (await sessionLives())) {
        showToast({ text: w().common.deleteFailed, failed: true });
      }
    } finally {
      store.show(ids);
    }
  }

  return (ids, options = {}) => {
    if (ids.length === 0) {
      return;
    }
    const versionOnly = options.versionOnly === true;
    store.hide(ids, { versionOnly });
    // the row owns the delayed commit, on its own clock (`DISCARD_GRACE_MS`, not the toast's): its undo cancels the purge, a redo hides
    // the frames again and arms the purge anew, and a purge that ran makes the row dead
    let timer: ReturnType<typeof setTimeout> | undefined;
    const row: { act?: string | undefined } = {};
    function arm(): void {
      timer = setTimeout(() => {
        timer = undefined;
        void purge(ids, versionOnly);
        if (row.act !== undefined) {
          useActStore().markDead(row.act, DEAD_REASONS.settled);
        }
      }, DISCARD_GRACE_MS);
    }
    const toastId = showToast({
      text: versionOnly ? VERSION_WORDS.discarded : discardedText(ids.length),
      mark: 'trash',
      undo: () => {
        clearTimeout(timer);
        timer = undefined;
        store.show(ids);
      },
      redo: () => {
        store.hide(ids, { versionOnly });
        arm();
      },
      // deletes in a row are one toast that counts them all, one «Скасувати» restores every one, and its end purges every one
      ...(versionOnly ? {} : { tally: { kind: 'discard', count: ids.length, say: discardedText } }),
    });
    row.act = toastAct(toastId);
    arm();
  };
}

/**
 * «У кошик» (Del) of the gallery and the viewer: the studio's trash with its undo (`trash`), or in the anonymous session, which
 * has none, `useDiscardFrames`. `settled` hears, once the studio has answered, whether any frame went (the session's delete is at once:
 * always true). Call it in `setup`.
 */
export function useTrashOrDiscard(
  trash: (ids: readonly FrameId[], undone?: () => void) => Promise<boolean>,
): (ids: readonly FrameId[], undone?: () => void, settled?: (went: boolean) => void) => void {
  const anonymous = useScopeAnonymous();
  const discard = useDiscardFrames();
  return (ids, undone, settled) => {
    if (anonymous.value) {
      discard(ids);
      settled?.(true);
    } else {
      void trash(ids, undone).then((went) => settled?.(went));
    }
  };
}
