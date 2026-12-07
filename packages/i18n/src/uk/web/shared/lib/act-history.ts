import { cPreview } from '../../widgets/c-preview.ts';

/** The Ukrainian words of `web/shared/lib/act-history`: the redo button and why a row of the history is dead. */
export const actHistory = {
  /** The button that does an undone act again (the undo button is `common.undo`). */
  redo: cPreview.area.redo,
  /** Why a row is dead, in the words of its tooltip. */
  dead: {
    gone: 'Цього вже немає',
    expired: 'Час скасування минув',
    // Why an action can't be undone: something later made its result final.
    settled: 'Вже остаточно',
    superseded: 'Є новіша зміна',
    // Why an undo is refused: the folder or collection to remove is no longer empty.
    notEmpty: 'Уже не порожній',
  },
};
