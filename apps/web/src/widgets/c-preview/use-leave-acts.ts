import { revivableName } from '../../entities/frame/index.ts';
import {
  useMovePick,
  usePlaceDialog,
  usePurgeConfirm,
  useVersionsWith,
} from '../../features/frame-actions/index.ts';

import type { SelectionActions } from '../../features/frame-actions/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** What the acts that take the open frame away read of the viewer and ask of it. */
export interface LeaveActsSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** The frame is in the trash. */
  trashed: () => boolean;
  /** Deleting for good is for a device that may (the PC alone). */
  canPurge: boolean;
  /** The gallery's actions on frames. */
  gallery: SelectionActions;
  /** The frame to leave for: the next one, else the previous one; undefined when the gallery is left. */
  neighbour: () => FrameId | undefined;
  /** The viewer is asked to show `id`. */
  open: (id: FrameId) => void;
  /** The viewer is asked to close. */
  close: () => void;
}

/**
 * The acts after which the open frame is gone from this list, and the questions some of them ask first: «У кошик», «Відновити»,
 * «Видалити назавжди» (the PC alone, after one confirm), «Перемістити…» (the project picker, whose last row opens the dialog) and the anonymous session's keep (the dialog: workspace, then
 * project). Each steps to the next frame, else the previous one, else the gallery (`stepAway`).
 */
export function useLeaveActs(source: LeaveActsSource) {
  const { frameId, frame, trashed, gallery } = source;
  const versionsWith = useVersionsWith();
  const confirmPurge = usePurgeConfirm(gallery.purge);

  /** Leaves the open frame for the next one, else the previous one, else the gallery (it is gone from this list). */
  function stepAway(): void {
    const neighbour = source.neighbour();
    if (neighbour === undefined) {
      source.close();
    } else {
      source.open(neighbour);
    }
  }

  // «Відновити» asks where to, as in the gallery: a confirmation with the place to change, never nowhere; «Перемістити…» and the
  // anonymous session's keep go through the same dialog, and the next frame is shown as after «Видалити»
  const options = {
    restore: gallery.restore,
    projectOf: () => frame()?.projectId,
    moved: stepAway,
    restoring: stepAway,
  };
  const placeDialog = usePlaceDialog(options);
  const movePick = useMovePick(placeDialog, options);

  /** «Перемістити…» from the viewer's menu and the key M: the picker for the open frame; in the session «Зберегти в колекцію…» (from its buttons too) opens the dialog. */
  function move(): void {
    const id = frameId();
    if (id !== null) {
      movePick.ask([id]);
    }
  }

  /**
   * «У кошик» (in the session «Видалити»; with its «Скасувати» toast), then the next frame, else the previous one, else the gallery.
   * The toast's undo brings the viewer back to the frame, but only while it is still on the neighbour the act stepped to: a viewer that
   * moved on or closed is left alone, and a restore made any other way never moves it.
   */
  function trash(): void {
    const id = frameId();
    if (id === null) {
      return;
    }
    const shown = source.neighbour();
    const back = (): void => {
      if (shown !== undefined && frameId() === shown) {
        source.open(id);
      }
    };
    // the studio may refuse (a job reads the frame): the frame then stays in view and the toast says why; the step is to the
    // neighbour read now, for the lists no longer hold the frame once the answer is in, and only while the viewer is still on it
    const settled = (went: boolean): void => {
      if (!went || frameId() !== id) {
        return;
      }
      if (shown === undefined) {
        source.close();
      } else {
        source.open(shown);
      }
    };
    gallery.run('trash', [id], undefined, { undone: back, settled });
  }

  /** «Відновити»: asks where the frame goes back to; the answer steps to the next frame at once, as after «У кошик» (`restoring`). */
  function restore(): void {
    const id = frameId();
    const open = frame();
    if (id !== null) {
      placeDialog.askRestore([
        {
          id,
          projectId: open?.projectId,
          deleted: open?.projectDeleted,
          revivable: open === undefined ? undefined : revivableName(open),
        },
      ]);
    }
  }

  /**
   * «Видалити назавжди»: the question first (the PC alone); the answer is `deleteForGood`. A frame that is not in the trash yet (Shift on
   * «У кошик», or Shift+Del) is trashed and deleted by the same call.
   */
  function askPurge(): void {
    const id = frameId();
    if (id !== null && source.canPurge) {
      confirmPurge.ask([id], versionsWith([id]), trashed() ? {} : { active: true });
    }
  }

  /** The confirm said yes: the next frame is shown at once, the files go. */
  function deleteForGood(): void {
    stepAway();
    void confirmPurge.confirm();
  }

  return { placeDialog, movePick, confirmPurge, move, trash, restore, askPurge, deleteForGood };
}
