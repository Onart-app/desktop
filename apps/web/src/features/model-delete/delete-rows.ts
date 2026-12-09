import { UNDO_WINDOW_MS } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  ActEnded,
  ActRefused,
  DEAD_REASONS,
  errorCode,
  useActStore,
} from '../../shared/lib/index.ts';
import { showToast, toastAct } from '../../shared/ui/index.ts';
import { undoRefusalText } from './delete-words.ts';
import { refreshInstalled, undoCall } from './delete-calls.ts';
import { useKeptNote } from './kept-note.ts';

import type { DeleteKind, DeleteSaid } from './delete-words.ts';
import type { HoldId } from '@onart/contracts';

/** How long a delete's toast offers «Скасувати» (the studio keeps the files longer, `UNDO_WINDOW_MS`), and a pointer on the toast stops its clock. */
export const UNDO_TOAST_MS = 30_000;

/**
 * Tells him an undo brought the files back but not the choice the delete had moved off them: the undo stands, and the choice that
 * stayed where the delete put it is told as a failure that stays in «Сповіщення». Every undo of a model's delete calls it on
 * `Undone.choiceStuck`.
 */
export const tellChoiceNotBack = (): void => {
  showToast({ text: w().web.features.modelDelete.choiceNotBack, failed: true });
};

/**
 * The toast of a delete with its row in the action history. Call it in `setup`; `deleteToast(kind, said, holds, again)` shows
 * `said` with the «Скасувати» that brings the `holds` back and a redo that runs `again` (the same delete once more, answering its new
 * holds), counting the row's `expires` from then. A failure as `said` (the delete went but a choice stayed on its file) also stays in «Сповіщення».
 */
export function useDeleteRows() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const kept = useKeptNote();
  const actStore = useActStore();

  /**
   * Brings the holds back, the last made first (each puts back the choice its delete moved, so a model's quants come back to the choice before
   * the first), taking each that came back off `holds`, so a retry asks only for the rest; one that cannot come back does not
   * stop the others. The first failure goes to the history in the user's words (a hold that is over ends the row: the files are gone for good).
   */
  async function undo(kind: DeleteKind, holds: HoldId[]): Promise<void> {
    kept.note = null;
    let failure: unknown;
    let choiceStuck = false;
    for (const holdId of holds.toReversed()) {
      try {
        const back = await undoCall(client, kind, holdId);
        choiceStuck ||= back.choiceStuck === true;
        holds.splice(holds.indexOf(holdId), 1);
        refreshInstalled(queryClient, orpc, kind);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure !== undefined) {
      throw errorCode(failure) === 'NOT_FOUND'
        ? new ActEnded(DEAD_REASONS.expired)
        : new ActRefused(undoRefusalText(failure));
    }
    if (choiceStuck) tellChoiceNotBack();
  }

  /**
   * The toast of a delete and its history row: undo brings the `first` holds back; redo runs `again`, which deletes the same
   * files once more and pushes their new holds onto the array it is given, so the row's `expires` is counted again from then. The array
   * outlives a redo that failed midway: the retry gets it with the holds of the files already deleted and goes on with the rest.
   */
  function deleteToast(
    kind: DeleteKind,
    said: DeleteSaid,
    first: readonly HoldId[],
    again: (holds: HoldId[]) => Promise<void>,
  ): void {
    let holds = [...first];
    let next: HoldId[] = [];
    const row: { act?: string | undefined } = {};
    const toast = showToast({
      ...(typeof said === 'string' ? { text: said } : { text: said.failure, failed: true }),
      mark: 'trash',
      undo: () => undo(kind, holds),
      redo: async () => {
        await again(next);
        holds = next;
        next = [];
        if (row.act !== undefined) {
          actStore.amend(row.act, { expires: Date.now() + UNDO_WINDOW_MS });
        }
      },
      expires: Date.now() + UNDO_WINDOW_MS,
      ttl: UNDO_TOAST_MS,
    });
    row.act = toastAct(toast);
  }

  return { deleteToast };
}
