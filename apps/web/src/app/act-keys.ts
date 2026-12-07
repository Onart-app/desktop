import { onBeforeUnmount, onMounted } from 'vue';

import { isEditable, noteKeyUsed, shortcutOf } from '../shared/lib/index.ts';
import { pressAct } from '../shared/ui/index.ts';

import type { ActDirection, KeyPress } from '../shared/lib/index.ts';

/** The part of a keyboard event the action keys read. */
export type ActKeyEvent = KeyPress & { defaultPrevented: boolean; repeat?: boolean };

/** What a press hides the action keys behind: a menu (it has its arrows) and a question (it must not lose its subject). */
const STANDS_ASIDE = '[role="menu"], [role="alertdialog"]';

/**
 * The direction an action key asks for, or null: `Ctrl+Z` is `undo`, `Ctrl+Shift+Z` and `Ctrl+Y` are `redo` (by the physical
 * key, so every layout works; Cmd counts as Ctrl). It stands aside for a text field (INPUT, TEXTAREA, SELECT, contenteditable keep
 * their own undo), for a menu or a question (an `alertdialog`) that holds the press or is open anywhere in `root`, for a key another
 * handler took and for a held key. A popover, the preview and the settings window are not in the way: a changed setting rolls back
 * where it was changed.
 */
export function actKey(
  event: ActKeyEvent,
  target: EventTarget | null,
  root: ParentNode = document,
): ActDirection | null {
  if (event.defaultPrevented || event.repeat === true || isEditable(target)) {
    return null;
  }
  const id = shortcutOf(event, 'act');
  if (id === null) {
    return null;
  }
  const inLayer = target instanceof Element && target.closest(STANDS_ASIDE) !== null;
  if (inLayer || root.querySelector(STANDS_ASIDE) !== null) {
    return null;
  }
  noteKeyUsed(id);
  return id === 'window.act-undo' ? 'undo' : 'redo';
}

/**
 * Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y roll the user's last act back and bring it forward again, anywhere outside a text field (`actKey`).
 * The root calls it once; the press runs `pressAct`, which says in a toast what it did.
 */
export function useActKeys(): void {
  const onKeydown = (event: KeyboardEvent): void => {
    const direction = actKey(event, event.target);
    if (direction === null) {
      return;
    }
    event.preventDefault();
    void pressAct(direction);
  };
  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
  });
}
