import { onBeforeUnmount, ref } from 'vue';

import { tooltipDelay } from './c-tooltip/hover-state.ts';

import type { Ref } from 'vue';

/** How long the pointer may be off both the button and the panel before a hover-opened panel closes, in ms (it crosses the gap between them). */
const HOVER_GRACE_MS = 250;

/**
 * Opens a popover on hover (after the tooltip's delay, `tooltipDelay`), keeps it open while the pointer is on the
 * button or on the panel, and closes it `HOVER_GRACE_MS` after the pointer leaves both. A click opens it "pinned"
 * (no hover closing); a click on a hover-opened panel pins it; a click on a pinned one closes it. Touch pointers
 * never open it by hover. Returns the handlers, and `onButton` / `onPanel` to bind them in a template.
 */
export function useHoverOpen(open: Ref<boolean>) {
  const pinned = ref(false);
  let openTimer = 0;
  let closeTimer = 0;

  function clear(): void {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = 0;
    closeTimer = 0;
  }

  /** The pointer came onto the button or the panel. */
  function enter(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      return;
    }
    clearTimeout(closeTimer);
    closeTimer = 0;
    if (!open.value && openTimer === 0) {
      openTimer = window.setTimeout(() => {
        openTimer = 0;
        pinned.value = false;
        open.value = true;
      }, tooltipDelay());
    }
  }

  /** The pointer left the button or the panel. */
  function leave(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      return;
    }
    clearTimeout(openTimer);
    openTimer = 0;
    if (open.value && !pinned.value && closeTimer === 0) {
      closeTimer = window.setTimeout(() => {
        closeTimer = 0;
        open.value = false;
      }, HOVER_GRACE_MS);
    }
  }

  /** A press of the button. */
  function press(): void {
    clear();
    if (!open.value) {
      pinned.value = true;
      open.value = true;
    } else if (pinned.value) {
      open.value = false;
    } else {
      pinned.value = true;
    }
  }

  /** The panel was opened by something else than the button (the bar's «⋯»): it stays until it is closed. */
  function pin(): void {
    clear();
    pinned.value = true;
  }

  /** The panel closed by itself (Esc, a press outside): forget the pin and the timers. */
  function closed(): void {
    clear();
    pinned.value = false;
  }

  onBeforeUnmount(clear);
  /** The listeners for `v-on` on the button (a press, the pointer coming and going) and on the panel (the pointer only). */
  const onButton = { click: press, pointerenter: enter, pointerleave: leave };
  const onPanel = { pointerenter: enter, pointerleave: leave };
  return { enter, leave, press, pin, closed, onButton, onPanel };
}
