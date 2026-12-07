import { imageFilesOf } from './image-files.ts';
import { shortcutPressed } from './shortcuts.ts';

/** What a single-key shortcut is not for: a field, a menu, a dialog (the open popover and the preview are dialogs). */
const IGNORED_TARGETS =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="menu"], [role="dialog"], [role="alertdialog"], dialog';

/**
 * Whether a key aimed at `target` belongs to something else — a field (it types), a menu (it has arrows) or a
 * dialog (it has its own keys) — so the page's single-letter shortcuts (Q, ?) stay out of it. `through` names a dialog (a selector)
 * that lets the key reach the page when it is the nearest of those the target sits in (the viewer lets «?» open the keys window):
 * a field or a menu inside it still keeps its key.
 */
export function keyIsForElse(target: Element | null, through?: string): boolean {
  const owner = target?.closest(IGNORED_TARGETS) ?? null;
  return owner !== null && !(through !== undefined && owner.matches(through));
}

const LAYER_TARGETS = '[role="menu"], [role="dialog"], [role="alertdialog"], dialog';

/**
 * Whether `target` sits inside a menu or a dialog (the settings modal, `c-confirm`, the open popover): a key that may
 * pass over a text field (Alt+Q) still stays out of these.
 */
export function keyIsInLayer(target: Element | null): boolean {
  return target?.closest(LAYER_TARGETS) != null;
}

/** What decides where a paste of pictures goes. */
interface PasteFacts {
  /** How many picture files the clipboard holds. */
  pictures: number;
  /** Whether the clipboard also holds plain text (a text copy, or a picture copied with its caption). */
  hasText: boolean;
  /** Whether the pointer is over the references zone. */
  overZone: boolean;
  /** Where the paste is aimed. */
  target: Element | null;
}

/** The prompt field's wrapper (`c-prompt-fields` marks it): the one field a picture-only paste may leave. */
const PROMPT_FIELD = '[data-prompt-field]';

/**
 * Whether a paste of pictures belongs to the references zone rather than to the gallery: with the pointer over the zone, or
 * from the prompt field when the clipboard holds a picture and no text. A field keeps its own paste otherwise (a clipboard with text
 * stays text), and so does a menu or a dialog; a clipboard with no picture is never the zone's.
 */
export function pasteGoesToRefs({ pictures, hasText, overZone, target }: PasteFacts): boolean {
  if (pictures === 0 || keyIsInLayer(target)) {
    return false;
  }
  if (isEditable(target)) {
    return !hasText && target?.closest(PROMPT_FIELD) != null;
  }
  return overZone;
}

/** Whether a key is aimed at something that types: an input, a textarea, a select or a contenteditable element (the field keeps its own Ctrl+Z). */
export function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Keeps the browser's bookmark dialog shut: a Ctrl+D that a handler stood down from (a menu or a dialog is open) is still the
 * studio's, so it is default-prevented and runs nothing — except in a text field, which keeps the browser's own key.
 */
export function holdBookmarkKey(event: KeyboardEvent): void {
  if (
    !event.defaultPrevented &&
    !isEditable(event.target) &&
    shortcutPressed(event, 'gallery') === 'frame.duplicate'
  ) {
    event.preventDefault();
  }
}

/**
 * The picture files of a paste that belongs to a zone (`pasteGoesToRefs`), or null when it does not and the field or the gallery keeps it.
 * `fromPrompt` false is a zone that only takes a paste with the pointer over it, never the prompt field's picture-only paste (the references').
 */
export function pastedPictures(
  event: ClipboardEvent,
  overZone: boolean,
  fromPrompt = true,
): File[] | null {
  const files = imageFilesOf(event.clipboardData?.files ?? null);
  const target = event.target instanceof Element ? event.target : null;
  const goes =
    !event.defaultPrevented &&
    (fromPrompt || !isEditable(target)) &&
    pasteGoesToRefs({
      pictures: files.length,
      hasText: event.clipboardData?.types.includes('text/plain') === true,
      overZone,
      target,
    });
  return goes ? files : null;
}
