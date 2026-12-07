import { notePressed, shortcutOf } from '../../shared/lib/index.ts';

/** The part of a keyboard event the settings keys read. */
export interface SettingsKeyEvent {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
}

/** What a settings key asks for: flip the page, close it, or only keep the browser's «Save page» away. */
export type SettingsKey = 'toggle' | 'close' | 'block';

/** The row of the shortcuts list a settings key that acts stands for; `block` only keeps the browser away and acts as no row. */
const ROW_OF: Readonly<Record<'toggle' | 'close', string>> = {
  toggle: 'window.settings',
  close: 'window.settings-close',
};

/** Notes the key as used for the keys window: the handler that acts on a `settingsKey` answer calls it (a probe of the answer never does). */
export function noteSettingsKey(event: SettingsKeyEvent, key: SettingsKey): void {
  if (key !== 'block') {
    notePressed(event, ROW_OF[key]);
  }
}

/**
 * The action a keydown asks of the settings page, or null when it is not ours. Ctrl+, flips it from
 * anywhere (also in a field, like Ctrl+\) by the physical comma key, so the Ukrainian layout works;
 * Esc closes it while it is `open`, unless something else took the press first: a menu, a popover
 * (they stop the event) or a field with an unsent edit, which reverts the draft and calls
 * `preventDefault`. A held key does nothing twice. Ctrl+S has no meaning on the page (the parameters panel,
 * which saves a prompt on it, is gone), but it must still not open the browser's «Save page» dialog: `block`.
 */
export function settingsKey(event: SettingsKeyEvent, open: boolean): SettingsKey | null {
  const id = event.metaKey ? null : shortcutOf(event, 'settings');
  if (open && id === 'generate.save-prompt') {
    return 'block';
  }
  if (event.repeat) {
    return null;
  }
  if (id === 'window.settings') {
    return 'toggle';
  }
  return open && id === 'window.settings-close' && !event.defaultPrevented ? 'close' : null;
}
