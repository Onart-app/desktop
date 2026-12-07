import { expect } from 'vitest';

import { SHORTCUTS } from '../shared/lib/index.ts';

import type { ShortcutHandler } from '../shared/lib/index.ts';

/** The physical keys the audit tries with every modifier combination: letters, digits and the named keys the studio reads. */
const CODES: readonly string[] = [
  ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCodePoint(65 + i)}`),
  ...Array.from({ length: 10 }, (_, i) => `Digit${String(i)}`),
  'Space',
  'Enter',
  'NumpadEnter',
  'Escape',
  'Delete',
  'Backspace',
  'Tab',
  'F2',
  'F5',
  'F6',
  'Home',
  'End',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Equal',
  'Minus',
  'NumpadAdd',
  'NumpadSubtract',
  'Numpad0',
  'Backslash',
  'Slash',
  'Period',
  'Comma',
  'BracketLeft',
  'BracketRight',
];

/** What `KeyboardEvent.key` says for a physical key, on a US layout (so Shift+Slash is «?»). */
function keyOf(code: string, shift: boolean): string {
  if (code.startsWith('Key')) {
    const letter = code.slice(3);
    return shift ? letter : letter.toLowerCase();
  }
  if (code.startsWith('Digit')) {
    return code.slice(5);
  }
  const named: Record<string, string> = {
    Space: ' ',
    NumpadEnter: 'Enter',
    Backslash: '\\',
    Slash: shift ? '?' : '/',
    Equal: shift ? '+' : '=',
    Minus: shift ? '_' : '-',
    NumpadAdd: '+',
    NumpadSubtract: '-',
    Period: '.',
    Comma: ',',
    BracketLeft: shift ? '{' : '[',
    BracketRight: shift ? '}' : ']',
  };
  return named[code] ?? code;
}

/** A chord of the list (`Ctrl+Shift+KeyS`) as the init of a real `KeyboardEvent`. */
function chordInit(chord: string): KeyboardEventInit & { code: string; key: string } {
  const parts = chord.split('+');
  const code = parts.at(-1) ?? '';
  const mods = new Set(parts.slice(0, -1));
  const shift = mods.has('Shift');
  return {
    code,
    key: keyOf(code, shift),
    ctrlKey: mods.has('Ctrl'),
    shiftKey: shift,
    altKey: mods.has('Alt'),
    metaKey: false,
    bubbles: true,
    cancelable: true,
  };
}

/** A keydown for a chord of the list. */
export const chordEvent = (chord: string): KeyboardEvent =>
  new KeyboardEvent('keydown', chordInit(chord));

/** The eight Ctrl / Shift / Alt combinations, written in the list's order. */
const MODIFIERS = [
  '',
  'Ctrl+',
  'Shift+',
  'Ctrl+Shift+',
  'Alt+',
  'Ctrl+Alt+',
  'Shift+Alt+',
  'Ctrl+Shift+Alt+',
];

/** Every chord string the audit tries: each candidate key with each modifier combination. */
const candidates = (): string[] =>
  CODES.flatMap((code) => MODIFIERS.map((mods) => `${mods}${code}`));

/** The chords the list gives to `handler`. */
function listedChords(handler: ShortcutHandler): string[] {
  return SHORTCUTS.flatMap((row) => row.chords[handler] ?? []);
}

/**
 * Checks one handler against the shortcuts list, both ways. `expected` names what each listed chord must
 * resolve to; `resolve` is the handler as a pure function of a keydown (null when it ignores the press).
 * Fails when a listed chord resolves to something else (or nothing), when the list names a chord the
 * expectations do not know, and — trying every candidate key with every modifier combination — when the
 * handler reads a chord the list does not show.
 */
export function auditHandler(
  handler: ShortcutHandler,
  resolve: (event: KeyboardEvent) => string | null,
  expected: Readonly<Record<string, string>>,
): void {
  const listed = listedChords(handler);
  expect([...listed].sort(), `the chords of ${handler} in the list`).toEqual(
    Object.keys(expected).sort(),
  );
  for (const chord of listed) {
    expect(resolve(chordEvent(chord)), `${handler}: ${chord}`).toBe(expected[chord]);
  }
  const handled = candidates().filter((chord) => resolve(chordEvent(chord)) !== null);
  expect(handled.sort(), `the chords ${handler} reads but the list does not show`).toEqual(
    [...listed].sort(),
  );
}
