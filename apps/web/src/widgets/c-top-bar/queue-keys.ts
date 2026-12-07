import {
  keyIsForElse,
  keyIsInLayer,
  listMoveOf,
  rowFocusTarget,
  noteKeyUsed,
  shortcutOf,
  shortcutPressed,
} from '../../shared/lib/index.ts';

/** The width of the top bar's popovers on a desktop, in px: the queue's, the downloads', the history's and the memory window's (its rows need the room). */
export const POPOVER_WIDTH = 460;

/**
 * What a queue key asks for: [Q] opens or closes the popover, [Shift]+[Q] pauses or resumes the queue, [Alt]+[Q] opens
 * the popover from anywhere, a text field too (right after Ctrl+Enter the focus is still in the prompt).
 */
export type QueueKey = 'toggle' | 'pause' | 'open';

/** What an open list of the bar answers its keys with ({@link listKeydown}). */
export interface ListKeys {
  /** The key that opened the list, which closes it. */
  handler: 'history' | 'downloads';
  close: () => void;
  rows: readonly HTMLElement[];
  /** Whether the press is the key of the focused row. */
  isRowKey: (event: KeyboardEvent) => boolean;
  /** Presses the focused row, by its `data-key`. */
  press: (key: string | undefined) => void;
}

/** The part of a keyboard event the queue keys read. */
export interface QueueKeyEvent {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
}

/**
 * The queue key a press stands for, or null: [Q] and [Shift]+[Q] by the physical key (so they work on the
 * Ukrainian layout), with no Ctrl, Cmd or Alt, not already handled, and not aimed at a field, a menu or a dialog;
 * [Alt]+[Q] (no other modifier) works in a text field too, but not inside a menu or a dialog. Inside the open popover the
 * popover reads [Q] and [Shift]+[Q] itself.
 */
export function queueKey(event: QueueKeyEvent, target: Element | null): QueueKey | null {
  if (event.ctrlKey || event.metaKey || event.defaultPrevented) {
    return null;
  }
  const id = shortcutPressed(event, 'queue');
  if (id === 'queue.open-field') {
    return keyIsInLayer(target) ? null : 'open';
  }
  if (id === null || keyIsForElse(target)) {
    return null;
  }
  return id === 'queue.pause' ? 'pause' : 'toggle';
}

/**
 * Whether a press is the key that opens and closes a list of the bar (`handler`, by the physical key): no Ctrl, Cmd, Alt or Shift, not
 * held, not already handled, and not aimed at a field, a menu or a dialog (an open list reads it itself).
 */
export function listOpenKey(
  event: QueueKeyEvent & { repeat?: boolean },
  target: Element | null,
  handler: 'history' | 'downloads',
): boolean {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    event.repeat === true
  ) {
    return false;
  }
  const id = shortcutOf(event, handler);
  if (id === null || keyIsForElse(target)) {
    return false;
  }
  noteKeyUsed(id);
  return true;
}

/** Whether a press is the key that opens and closes the downloads list ([J]). */
export const downloadsOpenKey = (
  event: QueueKeyEvent & { repeat?: boolean },
  target: Element | null,
): boolean => listOpenKey(event, target, 'downloads');

/** What a key pressed inside the open popover asks for: close it, pause or resume the queue, or clear the queue. */
export type PopoverKey = 'close' | 'pause' | 'clear';

/**
 * The popover's own keys, read by its `onKeydown` because the page-wide ones ignore a dialog: [Q] closes it,
 * [Shift]+[Q] pauses or resumes, [Shift]+[Del] clears the queue. By the physical key, no Ctrl, Cmd or Alt; a held key does
 * not repeat an action. Null for anything else (the arrows, Del on a row and Esc are the popover's too, handled apart).
 */
export function popoverKey(event: QueueKeyEvent & { repeat?: boolean }): PopoverKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat === true) {
    return null;
  }
  switch (shortcutPressed(event, 'local')) {
    case 'queue.toggle':
      return 'close';
    case 'queue.pause':
      return 'pause';
    case 'queue.clear':
      return 'clear';
    default:
      return null;
  }
}

/**
 * What a list key does in a popover list: the arrows, Home and End move the focus over `rows` (`rowFocusTarget`). Answers the index of the
 * row that had the focus before the key (-1 for none) and whether the key moved the focus, so the caller handles its own keys (Del, Enter)
 * when it did not.
 */
export function walkRows(
  event: KeyboardEvent,
  rows: readonly HTMLElement[],
): { current: number; moved: boolean } {
  const current = rows.indexOf(document.activeElement as HTMLElement);
  const move = shortcutPressed(event, 'queue-list') === 'queue.list' ? listMoveOf(event) : null;
  const target = rowFocusTarget(move, current, rows.length);
  if (target === null) {
    return { current, moved: false };
  }
  rows[target]?.focus();
  return { current, moved: true };
}

/** A key inside an open list of the bar: its own key closes it, the arrows walk the rows, the row's key presses the focused one; those stay inside. */
export function listKeydown(event: KeyboardEvent, list: ListKeys): void {
  if (listOpenKey(event, null, list.handler)) {
    list.close();
  } else {
    const { current, moved } = walkRows(event, list.rows);
    if (!moved) {
      if (!list.isRowKey(event) || current < 0) {
        return;
      }
      list.press(list.rows[current]?.dataset.key);
    }
  }
  event.preventDefault();
  event.stopPropagation();
}
