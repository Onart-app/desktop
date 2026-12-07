import { isFinger, useLongPress } from './use-long-press.ts';

import type { LongPress, PressPoint } from './use-long-press.ts';

/** A `contextmenu` within this many ms of a finger's menu is the same request (a long press fires `contextmenu` too). */
const MENU_DEBOUNCE_MS = 600;

/** What `useMenuAsk` gives a row or a chip: bind `onContextMenu` and the `press` handlers on its pressable element. */
export interface MenuAsk {
  /**
   * `contextmenu`: stops the browser's own menu and asks for ours. The keyboard's menu key has no position (the event
   * reports 0, 0), so the menu hangs from the element's bottom-left, `inset` px from its left edge.
   */
  onContextMenu: (event: MouseEvent) => void;
  /** The long press of a finger (`use-long-press.ts`), which asks for the menu too. */
  press: LongPress;
}

/**
 * The way a row of a list or a chip asks for its context menu (the project rows, the saved-prompt chips, the gallery's tiles): a right click,
 * the keyboard's menu key or the long press of a finger, whose `contextmenu` that follows is the same request (600 ms
 * debounce, armed by a finger's ask only: a mouse's right click right after Esc must open the menu again). `ask` gets the point and whether a finger did it, so the menu lights no row for it.
 * With `onLongPress` the finger's rest means something else (the tile selects): `press` calls it, and the finger's
 * `contextmenu` is stopped (the browser's own menu never shows) without asking for ours.
 */
export function useMenuAsk(
  ask: (point: PressPoint, byTouch: boolean) => void,
  inset: number,
  onLongPress?: (point: PressPoint) => void,
): MenuAsk {
  let menuAt = -Infinity;
  const open = (point: PressPoint, byTouch: boolean): void => {
    const now = performance.now();
    if (now - menuAt > MENU_DEBOUNCE_MS) {
      menuAt = byTouch ? now : -Infinity;
      ask(point, byTouch);
    }
  };
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    // Chromium types a long press's `contextmenu` as a PointerEvent; a pen counts as a finger
    const byTouch = isFinger((event as Partial<PointerEvent>).pointerType);
    if (byTouch && onLongPress !== undefined) {
      return;
    }
    if (event.clientX === 0 && event.clientY === 0) {
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      open({ x: box.left + inset, y: box.bottom }, false);
      return;
    }
    open({ x: event.clientX, y: event.clientY }, byTouch);
  };
  const press = useLongPress(
    onLongPress ??
      ((point) => {
        open(point, true);
      }),
  );
  return { onContextMenu, press };
}
