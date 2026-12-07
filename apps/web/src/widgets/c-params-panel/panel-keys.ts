import { notePressed, shortcutOf } from '../../shared/lib/index.ts';

/** What a key asks of the parameters panel. */
export type PanelKey =
  /** Ctrl+Enter: generate, from anywhere, fields included. */
  | { kind: 'generate' }
  /** Alt+1…9: the profile at this place of the list (0-based). */
  | { kind: 'profile'; index: number }
  /** Ctrl+S: save the prompt (or the negative, when the focus is in it) as a chip. */
  | { kind: 'save' }
  /** Ctrl+K: correct the prompt (only with the focus inside the panel). */
  | { kind: 'correct' }
  /** Esc in a field of the panel: the focus goes back to the frame that sent it here (T, E), when one did. */
  | { kind: 'frame' };

/** The part of a keyboard event the panel's keys read. */
export interface PanelKeyEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** The row of the shortcuts list each panel key stands for. */
const ROW_OF: Readonly<Record<PanelKey['kind'], string>> = {
  generate: 'generate.run',
  profile: 'generate.profile',
  save: 'generate.save-prompt',
  correct: 'generate.correct',
  frame: 'generate.back-to-frame',
};

/**
 * Notes the key as used for the keys window: the handler that acts on `key` calls it, and `panelKey` only reads (the panel's handlers
 * can still refuse a key it names: Esc with no frame to go back to, Ctrl+S under a layer).
 */
export function notePanelKey(event: PanelKeyEvent, key: PanelKey): void {
  notePressed(event, ROW_OF[key.kind]);
}

/** The panel keys that take Ctrl alone, by the id of their row in the shortcuts list. */
const CTRL_KEYS: Readonly<Record<string, PanelKey>> = {
  'generate.run': { kind: 'generate' },
  'generate.save-prompt': { kind: 'save' },
  'generate.correct': { kind: 'correct' },
};

/**
 * The panel key a press stands for, or null. The chords are the panel's rows of the shortcuts list: Alt and a digit for the
 * profiles (AltGr, which Windows reports as Ctrl+Alt, is a letter-maker and stays out), Ctrl alone for the rest, Esc bare, no Shift
 * (Ctrl+Shift+S is «Зберегти як…» of the gallery) and no Cmd. The chords are read by their physical key, so the Ukrainian
 * layout works, and Enter is the key's name, so the numpad's counts too.
 */
export function panelKey(event: PanelKeyEvent): PanelKey | null {
  if (event.metaKey || event.shiftKey || (event.ctrlKey && event.altKey)) {
    return null;
  }
  const id = shortcutOf(event, 'panel') ?? '';
  if (event.ctrlKey) {
    return CTRL_KEYS[id] ?? null;
  }
  if (event.altKey) {
    return id === 'generate.profile'
      ? { kind: 'profile', index: Number(event.code.slice(5)) - 1 }
      : null;
  }
  return id === 'generate.back-to-frame' ? { kind: 'frame' } : null;
}
