/**
 * A modal window's backdrop that closes it only when a press both begins and ends on it, so a selection dragged out of a field
 * closes nothing: `down` and `click` go on the backdrop, `forget` on a press inside the window.
 */
export function backdropPress(close: () => void) {
  let pressed = false;
  return {
    down(event: PointerEvent): void {
      pressed = event.target === event.currentTarget;
    },
    click(event: MouseEvent): void {
      const closes = pressed && event.target === event.currentTarget;
      pressed = false;
      if (closes) {
        close();
      }
    },
    forget(): void {
      pressed = false;
    },
  };
}
