import { useQueryClient } from '@tanstack/vue-query';

import {
  bringBackVersions,
  invalidateFrames,
  trashVersions,
  VERSION_WORDS,
} from '../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { conflictLine, errorReason, refusalToast } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { trashFailureToast, trashFlip } from './frame-refusal.ts';
import { useDiscardFrames } from './use-discard.ts';

import type { RemovedVersion } from '../../entities/frame/index.ts';
import type { FrameId } from '@onart/contracts';

/** The two calls on a version of the trash, each rethrowing a refusal and asking the lists again: what a row's undo and redo are. */
function useVersionCalls() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  return {
    /** Puts the version back into its card (and makes it main again if it was). */
    bringBack: async (version: RemovedVersion): Promise<void> => {
      await bringBackVersions(client, [version]);
      await invalidateFrames(queryClient, orpc);
    },
    /** Puts the version, alone, in the trash. */
    takeAway: async (version: RemovedVersion): Promise<void> => {
      await trashVersions(client, [version.id]);
      await invalidateFrames(queryClient, orpc);
    },
  };
}

/**
 * The ✕ of a version in the viewer's history: `frames.trash { versionOnly }` puts that version alone in the trash and the
 * card's main passes on if it was the one; the toast «Версію у кошику» offers «Скасувати», which brings it back (and, if it was the
 * main, makes it main again), and its row's redo puts it in the trash again. In the anonymous session, which has no trash, the
 * same ✕ takes the version off at once and deletes it when the toast goes (`useDiscardFrames`). A refusal (a job reads the version)
 * is told in its own words. Call it in `setup`.
 */
export function useRemoveVersion(): (version: RemovedVersion) => Promise<void> {
  const { bringBack, takeAway } = useVersionCalls();
  const anonymous = useScopeAnonymous();
  const discard = useDiscardFrames();

  return async (version) => {
    if (anonymous.value) {
      discard([version.id], { versionOnly: true });
      return;
    }
    try {
      await takeAway(version);
    } catch (error) {
      showToast(trashFailureToast(error, 1));
      return;
    }
    showToast({
      text: VERSION_WORDS.removed,
      frames: [version.id],
      undo: () => bringBack(version),
      redo: () => trashFlip(1, () => takeAway(version)),
    });
  };
}

/**
 * «Відокремити» on a version of the viewer's history (`frames.detach`): the version leaves its card and stands as an image of its own,
 * and the strip and the gallery follow the events. It loses nothing, so the toast is a plain fact with no «Скасувати»; a refusal (a job
 * reads it, the gallery is on the move) is told in its own words. Call it in `setup`.
 */
export function useDetachVersion(): (id: FrameId) => Promise<void> {
  const { client } = useStudioApi();
  return async (id) => {
    try {
      await client.frames.detach({ id });
    } catch (error) {
      showToast(refusalToast(conflictLine(errorReason(error)), VERSION_WORDS.detachFailed));
      return;
    }
    showToast({ text: VERSION_WORDS.detached });
  };
}
