import { onBeforeUnmount, watch } from 'vue';

import { setToastAnchor, toastAnchor } from '../../shared/ui/index.ts';

import type { Ref } from 'vue';

/** The viewer's floating bar as the stage draws it (`c-image-stage`): absent in «На всю область» (it is `off`) and in a comparison. */
const BAR = '.c-image-stage__bar:not(.c-image-stage__off)';

/** What the anchor reads of the viewer. */
export interface ToastAnchorSource {
  /** The dialog's element (absent while the viewer is closed): the stage's bar is looked up in it. */
  box: Readonly<Ref<HTMLElement | null>>;
  /** The phone's viewer: its bar is as wide as the screen, so its axis is the window's and the toasts keep it. */
  phone: Readonly<Ref<boolean>>;
  /** Changes whenever the bar may come, go or move (the mode, the full view, a comparison, the frame). */
  state: () => unknown;
}

/**
 * Stands the toasts on the axis of the viewer's floating bar while it shows (the gallery does the same for its bars: `setToastAnchor`), not on
 * the window's middle, which the side panel makes a long way off it. The page's `--toast-x` steps aside while the bar shows (`c-preview`'s
 * stylesheet); without a bar the toasts keep the window's centre. What the gallery had set is put back when the viewer closes.
 */
export function useToastAnchor({ box, phone, state }: ToastAnchorSource): void {
  let before: number | null = null;
  let observer: ResizeObserver | undefined;
  let watched: Element | null = null;

  /** The observer watches the dialog and the bar of the moment: it starts again when the bar changes (`watched` first: a notification may come at once). */
  function follow(dialog: HTMLElement, bar: Element | null): void {
    watched = bar;
    observer?.disconnect();
    observer?.observe(dialog);
    if (bar !== null) {
      observer?.observe(bar);
    }
  }

  function place(): void {
    const dialog = box.value;
    if (dialog === null) {
      return;
    }
    const bar = phone.value ? null : dialog.querySelector(BAR);
    const rect = bar?.getBoundingClientRect();
    setToastAnchor(rect !== undefined && rect.width > 0 ? rect.left + rect.width / 2 : null);
    if (bar !== watched) {
      follow(dialog, bar);
    }
  }

  function leave(): void {
    observer?.disconnect();
    observer = undefined;
    watched = null;
    setToastAnchor(before);
  }

  watch(
    box,
    (element) => {
      if (element === null) {
        leave();
        return;
      }
      before = toastAnchor.value;
      if (typeof ResizeObserver !== 'undefined') {
        // the dialog's own size moves the stage (a resize, the side panel), the bar's size its content
        observer = new ResizeObserver(place);
        observer.observe(element);
      }
      place();
    },
    { flush: 'post' },
  );
  watch([state, phone], place, { flush: 'post' });
  onBeforeUnmount(() => {
    if (box.value !== null) {
      leave();
    }
  });
}
