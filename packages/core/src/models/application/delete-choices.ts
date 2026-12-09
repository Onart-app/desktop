import type { HoldId } from '@onart/contracts';

/**
 * A choice a delete moves off the files it takes (a model's chosen quant, the assistant's file): read before the files move, so it knows
 * what they were; `apply` moves it once they are held, `undo` puts it back when the hold comes back, unless it was changed since.
 */
export interface ChoiceMove {
  apply: () => Promise<void>;
  undo: () => Promise<void>;
}

/** The choices each open hold moved off its files, kept for its undo until its window ends; `onError` hears a move or a restore that failed. */
export const makeMovedChoices = (onError: (error: unknown, what: string) => void) => {
  const moved = new Map<HoldId, ChoiceMove>();
  return {
    /**
     * Moves the choices off the files of a hold just made; a failure is told and the delete stands (the purge forgets what named them).
     * Answers whether the choices are where the delete means them to be: false when the move failed, so the delete can say so.
     */
    move: async (id: HoldId, move: ChoiceMove | undefined): Promise<boolean> => {
      if (move === undefined) {
        return true;
      }
      try {
        await move.apply();
        moved.set(id, move);
        return true;
      } catch (error) {
        onError(error, 'move a choice off a deleted file');
        return false;
      }
    },
    /** Puts back the choices a hold moved, once its files are back; a failure is told, the files stay back, and the answer is false so the undo can say so. */
    restore: async (id: HoldId): Promise<boolean> => {
      const move = moved.get(id);
      moved.delete(id);
      try {
        await move?.undo();
        return true;
      } catch (error) {
        onError(error, 'put a choice back on a restored file');
        return false;
      }
    },
    /** The hold's window ended: its choices stay where they went. */
    forget: (id: HoldId): void => {
      moved.delete(id);
    },
  };
};
