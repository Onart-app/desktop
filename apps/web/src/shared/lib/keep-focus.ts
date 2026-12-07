/**
 * A mouse press on a button leaves focus on the dialog that holds it, not on the button (call it from the dialog's
 * `mousedown`): Space and the arrows then still reach the dialog's keys instead of pressing the button that was
 * clicked last, and a chevron that goes away after its click (`v-if` at the end of a row) takes no focus with it, so
 * the dialog's Esc keeps working (the viewer's cross-check). Tab still reaches the buttons. `holder` is the
 * dialog's root, which has a `tabindex`.
 */
export function keepFocusOnPress(event: MouseEvent, holder: HTMLElement | null): void {
  if (event.target instanceof Element && event.target.closest('button') !== null) {
    event.preventDefault();
    holder?.focus({ preventScroll: true });
  }
}
