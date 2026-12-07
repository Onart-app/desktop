import { nextTick, watch } from 'vue';

import { keepFocusOnPress, restoreFocus, trapTab } from '../../shared/lib/index.ts';

import type { Ref } from 'vue';

/** What the dialog's focus reads of the viewer. */
export interface PreviewFocusSource {
  /** The dialog's element. */
  box: Readonly<Ref<HTMLElement | null>>;
  /** The viewer is open. */
  open: () => boolean;
  /** The comment field was asked for: it takes the focus itself, and the wish is dropped when the viewer closes. */
  fieldAsked: Ref<boolean>;
}

/** The dialog holds the focus, or nothing does (the page itself): closing it should return the focus. */
function holdsFocus(box: HTMLElement | null): boolean {
  const { activeElement } = document;
  return (
    activeElement === null ||
    activeElement === document.body ||
    box?.contains(activeElement) !== false
  );
}

/**
 * Where the focus is in the viewer's dialog: it moves into the dialog when it opens and goes back to where it was when it closes (or,
 * when that is gone, to the gallery's tile) unless it left the dialog by itself; a mouse press on a button leaves it on the dialog, so Space still switches «На всю область»
 * instead of pressing the button that was clicked last (Tab still reaches the buttons); Tab stays inside the dialog.
 */
export function usePreviewFocus({ box, open, fieldAsked }: PreviewFocusSource) {
  let opener: Element | null = null;
  watch(open, async (isOpen) => {
    if (isOpen) {
      opener = document.activeElement;
      // a field that was asked for takes the focus itself (it may be there before this tick ends)
      const asked = fieldAsked.value;
      await nextTick();
      if (!asked) {
        box.value?.focus({ preventScroll: true });
      }
    } else {
      fieldAsked.value = false;
      // focus that moved out of the dialog by itself (a hand-off: the parameters panel's prompt took it) is not taken back
      if (holdsFocus(box.value)) {
        restoreFocus(opener);
      }
      opener = null;
    }
  });

  function keepFocus(event: MouseEvent): void {
    keepFocusOnPress(event, box.value);
  }

  /** Keeps Tab inside the dialog: from the last control to the first and back (the inert parts, the phone's closed sheet and the hidden side panel, are passed over). */
  function trapDialogTab(event: KeyboardEvent): void {
    trapTab(event, box.value);
  }

  return { keepFocus, trapTab: trapDialogTab };
}
