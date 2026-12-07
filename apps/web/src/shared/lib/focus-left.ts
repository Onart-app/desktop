/**
 * Whether a `focusout` is the focus really leaving, for a field that commits when it is left: false while the window itself has
 * lost focus (a native dialog or Alt+Tab took it: the text is not final), and, when the event is given, false while focus only
 * moves to another control inside the element the listener is on (a field and its own button).
 */
export function focusLeft(event?: FocusEvent): boolean {
  if (!document.hasFocus()) {
    return false;
  }
  const scope = event?.currentTarget;
  const next = event?.relatedTarget;
  return !(scope instanceof Node && next instanceof Node && scope.contains(next));
}
