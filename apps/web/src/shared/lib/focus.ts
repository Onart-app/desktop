import { isTab } from './control-keys.ts';

/** The gallery's one tab stop: the tile that takes Tab (the cursor's, else the first frame). */
export const TILE_STOP = '[data-tile-key][tabindex="0"]';

/** What Tab reaches inside a layer: native controls that work, and anything given `tabindex="0"`. */
const TAB_STOPS =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** The element that is being given focus back right now, so a hint on it stays down (focus events run inside `focus()`). */
let returning: Element | null = null;

/**
 * Whether `el` has just been given focus back by a closing layer (a popover, a menu, a dialog) and not by the person: its
 * tooltip stays down, because nobody pointed at it or tabbed to it.
 */
export function focusIsReturned(el: Element): boolean {
  return returning === el;
}

/** Gives focus to `el` as a return from a closing layer: it gets the focus, and its hint does not open ({@link focusIsReturned}). */
export function focusBack(el: HTMLElement): void {
  returning = el;
  try {
    el.focus({ preventScroll: true });
  } finally {
    returning = null;
  }
}

/**
 * Gives focus back after an overlay (the preview, a popover, the shortcuts sheet) closes: to `opener`, the
 * element that had it when the overlay opened, or — when that is gone (a tile scrolled out of the virtual
 * list, a menu that closed) or was only the page itself — to the gallery's tab-stop tile (focus
 * never falls to `body`), or else to `fallback` (the control the overlay hangs from).
 */
export function restoreFocus(opener: Element | null, fallback?: HTMLElement | null): void {
  const back =
    opener instanceof HTMLElement && opener.isConnected && opener !== document.body
      ? opener
      : (document.querySelector<HTMLElement>(TILE_STOP) ?? fallback);
  if (back !== null && back !== undefined) {
    focusBack(back);
  }
}

/** Whether the keyboard (not a mouse click) put focus on `el`; true where `:focus-visible` is unknown. */
export function focusIsVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

/** The controls Tab reaches inside `holder`, in document order; one in an inert or hidden part is passed over. */
function tabStops(holder: ParentNode | null): HTMLElement[] {
  return [...(holder?.querySelectorAll<HTMLElement>(TAB_STOPS) ?? [])].filter(
    (stop) => stop.closest('[inert], [hidden], [aria-hidden="true"]') === null,
  );
}

/**
 * Keeps Tab inside `holder` (a popover, a dialog, a modal window): the press moves focus to the next control after the one
 * that has it, or the previous one with Shift, and past the last it comes round to the first. Focus on the holder itself, or on
 * an element that is no stop of its own (a row that takes focus by script), goes to the nearest stop after or before it; a
 * holder with no control keeps the focus on itself. Call it from the holder's `keydown` for a Tab press; it handles the press.
 */
export function trapTab(event: KeyboardEvent, holder: ParentNode | null): void {
  event.preventDefault();
  const stops = tabStops(holder);
  const here = document.activeElement;
  const first = stops[0];
  const last = stops.at(-1);
  if (first === undefined && holder instanceof HTMLElement) {
    holder.focus({ preventScroll: true });
    return;
  }
  if (here === null || !(holder instanceof Node) || !holder.contains(here)) {
    (event.shiftKey ? last : first)?.focus({ preventScroll: true });
    return;
  }
  const after = (stop: HTMLElement): boolean =>
    stop !== here && (here.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const before = (stop: HTMLElement): boolean =>
    stop !== here && (here.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
  const target = event.shiftKey ? (stops.findLast(before) ?? last) : (stops.find(after) ?? first);
  target?.focus({ preventScroll: true });
}

/** Where focus lands when a zone is entered: the gallery's tab-stop tile, else the zone's first control. */
function zoneEntry(zone: Element | null): HTMLElement | null {
  return zone?.querySelector<HTMLElement>(TILE_STOP) ?? tabStops(zone)[0] ?? null;
}

/**
 * Moves focus to the next zone of the page (the previous one with `backwards`), in the order given and round the ends: the zone
 * that holds focus now is the one before (a page with focus nowhere starts at the first, or at the last going back). A zone that
 * is missing, hidden, inert or has nothing to focus is passed over. True when focus moved.
 */
export function focusZone(zones: readonly (Element | null)[], backwards: boolean): boolean {
  const here = document.activeElement;
  const at = zones.findIndex((zone) => zone !== null && here !== null && zone.contains(here));
  const count = zones.length;
  const step = backwards ? -1 : 1;
  const start = at < 0 ? (backwards ? count : -1) : at;
  for (let i = 1; i <= count; i += 1) {
    const entry = zoneEntry(zones[(((start + step * i) % count) + count) % count] ?? null);
    entry?.focus({ preventScroll: true });
    if (entry !== null && document.activeElement === entry) {
      return true;
    }
  }
  return false;
}

/** The page's root attribute that says how focus last moved: `keys` after Tab, absent after a pointer press. */
const FOCUS_SOURCE_ATTRIBUTE = 'data-focus';

/**
 * Follows how focus last arrived, for the marks that only a keyboard earns (a text field shows no ring when clicked, since the
 * caret says it, but does when Tab brought it there): Tab sets `data-focus="keys"` on the root, a pointer press clears it. A
 * script moving focus (a key that opens a layer, a returned focus) changes nothing. Listens once, in the capture phase.
 */
function followFocusSource(): void {
  const root = document.documentElement;
  window.addEventListener(
    'keydown',
    (event) => {
      pointerLast = false;
      if (isTab(event)) {
        root.setAttribute(FOCUS_SOURCE_ATTRIBUTE, 'keys');
      }
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    () => {
      pointerLast = true;
      root.removeAttribute(FOCUS_SOURCE_ATTRIBUTE);
    },
    true,
  );
}

/** Whether the last input was a pointer press (a key since then makes it false). */
let pointerLast = false;

/**
 * Whether a layer that is opening now was asked for by a pointer press and not by a key: it then puts focus on its panel and
 * not on a row, so no ring is drawn that the pointer never asked for.
 */
export function openedByPointer(): boolean {
  return pointerLast;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  followFocusSource();
}
