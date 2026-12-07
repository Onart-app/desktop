/** The part of a keydown the control keys read: the key the press types (`KeyboardEvent.key`). */
export interface ControlKeyEvent {
  key: string;
}

/** The arrow a press names: the four directions of the arrow keys, or null for any other key. */
export type Arrow = 'up' | 'down' | 'left' | 'right';

/**
 * The standard keys of a control (a menu, a list, a slider, a switch, a field, a popover, a dialog): Esc, Enter, Tab,
 * Space, the arrows, Home and End. They are not shortcuts: a shortcut is a row of `shortcuts.ts`, read by `shortcutOf`.
 * Each predicate here is the one owner of its key, so a control reads its keys through the names below.
 */

/** Whether Ctrl, Cmd or Alt is held with the press: a command chord, never the plain key a control's own handler reads. */
export const hasCommandKey = (
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey'>,
): boolean => event.ctrlKey || event.metaKey || event.altKey;

/** Whether the press is Esc. */
export const isEscape = (event: ControlKeyEvent): boolean => event.key === 'Escape';

/** Whether the press is Enter (the main key or the numeric pad's, both type `Enter`). */
export const isEnter = (event: ControlKeyEvent): boolean => event.key === 'Enter';

/** Whether the press is Tab. */
export const isTab = (event: ControlKeyEvent): boolean => event.key === 'Tab';

/** Whether the press is the space bar. */
export const isSpace = (event: ControlKeyEvent): boolean => event.key === ' ';

/** Whether the press is Home. */
export const isHome = (event: ControlKeyEvent): boolean => event.key === 'Home';

/** Whether the press is End. */
export const isEnd = (event: ControlKeyEvent): boolean => event.key === 'End';

/** A list's movement key: ↓ and ↑ one row, Home and End to the ends. */
export type ListMove = 'down' | 'up' | 'home' | 'end';

/** The list movement a press names, or null for any other key. */
export function listMoveOf(event: ControlKeyEvent): ListMove | null {
  if (isHome(event)) {
    return 'home';
  }
  if (isEnd(event)) {
    return 'end';
  }
  const arrow = arrowOf(event);
  return arrow === 'down' || arrow === 'up' ? arrow : null;
}

/**
 * The row a list movement lands on in a list of `count` rows, from the focused row `current` (-1 when none has focus): the arrows step
 * and stop at the ends, Home and End jump, the first arrow from outside the list lands on the first row (down) or the last (up).
 * Null for no movement or an empty list.
 */
export function rowFocusTarget(
  move: ListMove | null,
  current: number,
  count: number,
): number | null {
  const last = count - 1;
  if (move === null || count === 0) {
    return null;
  }
  switch (move) {
    case 'down':
      return current < 0 ? 0 : Math.min(current + 1, last);
    case 'up':
      return current < 0 ? last : Math.max(current - 1, 0);
    case 'home':
      return 0;
    case 'end':
      return last;
  }
}

/** The arrow the press names (`'up'`…`'right'`), or null when it is not an arrow key. */
export function arrowOf(event: ControlKeyEvent): Arrow | null {
  switch (event.key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}
