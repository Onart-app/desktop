import { isEscape } from './control-keys.ts';

/** Floating layers that belong to the window but live outside it: a menu or a popover keeps its own Esc. */
const LAYERS = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/** Whether `event` is a plain Esc that nothing has taken yet. */
export const isFreeEscape = (event: KeyboardEvent): boolean =>
  isEscape(event) && !event.defaultPrevented;

/** A layer found above `target` that does not hold `el` floats over it; the window's own box holds it. */
const floatsOver = (target: Node, el: Element): boolean => {
  const layer = target instanceof Element ? target.closest(LAYERS) : null;
  return layer !== null && !layer.contains(el);
};

/**
 * Whether a key heard at `target` belongs to the widget `el`: it comes from the widget itself, from what holds it (the settings section,
 * the window's box, the body: a press on the description or on blank space leaves focus there) or from nothing in particular. A menu or a
 * dialog floating over it, and anything beside it (the section list), is not the widget's.
 */
export function belongsTo(target: EventTarget | null, el: Element | null): boolean {
  return (
    el !== null &&
    target instanceof Node &&
    (target.contains(el) || el.contains(target)) &&
    !floatsOver(target, el)
  );
}
