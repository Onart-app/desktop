import { settingsKey } from '../../features/settings-nav/index.ts';
import { isTab, shortcutOf } from '../../shared/lib/index.ts';

/** What a key pressed inside the settings window asks for: keep Tab inside, close the window, or only keep the browser's «Save page» away. */
export type SettingsModalKey = 'trap' | 'close' | 'block';

/**
 * The action of a keydown inside the settings window, or null when it is not the window's own (it still stops there,
 * so the page behind never hears it). Tab is trapped; Esc and Ctrl+, close the window (Esc yields to a field that
 * took it first — `settingsKey` skips a `defaultPrevented` press); Ctrl+S is blocked.
 */
export function settingsModalKey(event: KeyboardEvent): SettingsModalKey | null {
  if (isTab(event)) {
    return 'trap';
  }
  const key = settingsKey(event, true);
  return key === 'toggle' ? 'close' : key;
}

/**
 * Whether a key the window would stop belongs to the page's action history (`Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y`): it passes
 * both of the window's stops, so a setting that was just changed rolls back where it was changed. A field keeps its own undo (the
 * history's keys stand aside for it).
 */
export function passesToHistory(event: KeyboardEvent): boolean {
  return shortcutOf(event, 'act') !== null;
}
