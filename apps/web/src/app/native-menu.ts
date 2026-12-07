import { onBeforeUnmount, onMounted } from 'vue';

import { openTextMenu } from './text-menu.ts';

import type { TextField } from './text-menu.ts';

/** A field that holds text: it gets the studio's text menu instead of the browser's. */
const textFieldOf = (target: EventTarget | null): TextField | null => {
  if (target instanceof HTMLTextAreaElement) {
    return target;
  }
  if (
    target instanceof HTMLInputElement &&
    !['checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color'].includes(target.type)
  ) {
    return target;
  }
  return null;
};

/**
 * The browser's own right-click menu never shows (the user: «или ничего или наше контекстное меню»;
 * «в полях тоже можно добавить свое меню»): our menus open where they exist and prevent it themselves; a
 * text field opens the studio's text menu (`app/c-text-menu`); anywhere else a right click does nothing.
 * A touch keeps the system's own text selection and its menu: they are how a phone edits text.
 */
export const blockNativeMenu = (event: MouseEvent): void => {
  if (event.defaultPrevented || (event as PointerEvent).pointerType === 'touch') {
    return;
  }
  event.preventDefault();
  const field = textFieldOf(event.target);
  if (field !== null) {
    openTextMenu(field, { x: event.clientX, y: event.clientY });
  }
};

/** Wires `blockNativeMenu` for the whole page; the root calls it once. */
export function useNativeMenuGuard(): void {
  onMounted(() => {
    document.addEventListener('contextmenu', blockNativeMenu);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('contextmenu', blockNativeMenu);
  });
}
