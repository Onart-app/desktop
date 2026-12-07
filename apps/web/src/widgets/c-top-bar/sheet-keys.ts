import { settingsKey } from '../../features/settings-nav/index.ts';
import { keyIsForElse, shortcutOf } from '../../shared/lib/index.ts';

/** The part of a keyboard event the sheet's key reads. */
export interface SheetKeyEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

/**
 * Whether a press is «?»: Shift on the physical slash key (so it works on the Ukrainian layout too), or the
 * character itself, with no Ctrl, Cmd or Alt. This is the chord alone; `sheetKey` also checks where it goes.
 */
export function isSheetChord(event: SheetKeyEvent): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && shortcutOf(event, 'sheet') !== null;
}

/**
 * Whether a press opens the shortcuts sheet: «?», not already handled, and not aimed at a field, a menu or a
 * dialog (there «?» is a character, or the dialog's own business). While the sheet is open the owner closes
 * it on the chord alone, since focus sits in the sheet's own dialog. The viewer is a dialog that lets «?» through: it
 * wears `data-sheet-key`, and focus on it (or a button in it) opens the sheet there too.
 */
export function sheetKey(event: SheetKeyEvent, target: Element | null): boolean {
  return (
    isSheetChord(event) && !event.defaultPrevented && !keyIsForElse(target, '[data-sheet-key]')
  );
}

/**
 * Whether a key passes the keys window to the page behind it, focus inside the window or outside. The window is a modal: every key
 * stops at its box but these, which work on the whole window and not on the content under it: «?» (the window's own toggle), the
 * action history (`Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y`), the page's reload (`Ctrl+R`, `F5`), `Ctrl+,` (the settings take the window's
 * place) and `Ctrl+S` (the page keeps the browser's «Save page» away). Esc stays the window's: it closes it.
 */
export function passesFromKeysWindow(event: KeyboardEvent): boolean {
  if (isSheetChord(event)) {
    return true;
  }
  if (shortcutOf(event, 'act') !== null || (!event.metaKey && shortcutOf(event, 'app') !== null)) {
    return true;
  }
  const key = settingsKey(event, true);
  return key === 'toggle' || key === 'block';
}
