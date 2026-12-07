import { w } from '../../i18n/index.ts';
import { watch } from 'vue';

import { ACT_SLOT, dismissToast, flipLatestAct, showToast, toasts } from './toasts.ts';

import {
  ACT_BUTTONS,
  DEAD_REASONS,
  deadRowText,
  newestDone,
  nextRedo,
  useActStore,
} from '../../lib/index.ts';

import type { ActDirection, ActEntry, ActOutcome } from '../../lib/index.ts';

/** What a press says when there is nothing to flip. */
const nothing = (): Record<ActDirection, string> => ({
  undo: w().web.shared.ui.toast.nothingToUndo,
  redo: w().web.shared.ui.toast.nothingToRedo,
});

/**
 * The button of a press toast: one step the other way, only while `entry` is still the row that step takes; when the boundary moved on
 * (the user pressed in the list, made a new act) it says the row is superseded and flips nothing.
 */
async function flipBack(entry: ActEntry, back: ActDirection): Promise<void> {
  const outcome = await flipLatestAct(back, entry.id);
  if (outcome.kind === 'none') {
    showToast({ text: deadRowText(DEAD_REASONS.superseded, entry.label), slot: ACT_SLOT });
  }
}

/** Ends the watch of the press toast that stands, if any: one press toast is watched at a time. */
let stopWatching: (() => void) | null = null;

/**
 * Closes the press toast `id` the moment its button would no longer take `entry` (a new act cut the grey tail, the user pressed a row of
 * the list): a button that can only answer «Є новіша зміна» is never left on screen. The watch ends with the toast or with the next one.
 */
function closeWhenSuperseded(id: number, entry: ActEntry, back: ActDirection): void {
  stopWatching?.();
  const store = useActStore();
  const stop = watch(
    () => store.rows,
    (rows) => {
      const takes = back === 'undo' ? newestDone(rows, Date.now()) : nextRedo(rows);
      if (!toasts.some((toast) => toast.id === id)) {
        stop();
      } else if (takes?.id !== entry.id) {
        stop();
        dismissToast(id);
      }
    },
  );
  stopWatching = stop;
}

/**
 * The toast of a flip that went, with the button that flips it back: the act's own `undone` words («Кадр повернуто»), else «Скасовано — …», with «Повернути» after an undo; after a redo the act's
 * own label again with «Скасувати», as when the act was made (a «Повернуто» would read as the thing coming back). It takes the place of
 * the press toast that stands, so the button on screen always matches the row's state.
 */
function announce(outcome: ActOutcome): void {
  if (outcome.kind !== 'done') {
    // a dead row or a failure said so itself (`flipLatestAct`)
    return;
  }
  const { entry, direction } = outcome;
  if (entry.quiet === true) {
    // a stroke-by-stroke mode flips without a toast; the history icon pings by itself
    return;
  }
  const back: ActDirection = direction === 'undo' ? 'redo' : 'undo';
  const id = showToast({
    text:
      direction === 'undo'
        ? (entry.undone ?? w().web.shared.ui.toast.undone(entry.label))
        : entry.label,
    slot: ACT_SLOT,
    action: {
      label: ACT_BUTTONS[back],
      run: () => {
        void flipBack(entry, back);
      },
    },
  });
  closeWhenSuperseded(id, entry, back);
}

/**
 * What `Ctrl+Z` (`undo`) and `Ctrl+Shift+Z` / `Ctrl+Y` (`redo`) do: move the journal's boundary one row (the newest `done` row goes back, the oldest `undone` one comes back),
 * and say it in a toast («Скасовано — …» with «Повернути»; «Нічого скасовувати» on an empty stack). The toast records nothing. A press
 * during a running flip waits for it and takes the row that stands then.
 */
export async function pressAct(direction: ActDirection): Promise<void> {
  const outcome = await flipLatestAct(direction);
  if (outcome.kind === 'none') {
    showToast({ text: nothing()[direction], slot: ACT_SLOT });
    return;
  }
  announce(outcome);
}
