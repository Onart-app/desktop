import { describe, expect, it } from 'vitest';

import { modifierMask, parseChord } from './keys.ts';

describe('parseChord', () => {
  it('reads the zoom chords the SPA uses', () => {
    expect(parseChord('Ctrl+=')).toEqual({
      key: '=',
      code: 'Equal',
      windowsVirtualKeyCode: 187,
      modifiers: 2,
      text: undefined,
    });
    expect(parseChord('Ctrl+-')).toMatchObject({ key: '-', code: 'Minus', modifiers: 2 });
    // A plus after the modifiers is the key itself.
    expect(parseChord('Ctrl++')).toMatchObject({ key: '+', code: 'Equal', modifiers: 2 | 8 });
  });

  it('types letters in the case Shift gives them, and no text under Ctrl, Alt or Meta', () => {
    expect(parseChord('k')).toMatchObject({
      key: 'k',
      code: 'KeyK',
      windowsVirtualKeyCode: 75,
      text: 'k',
    });
    expect(parseChord('Shift+k')).toMatchObject({ key: 'K', modifiers: 8, text: 'K' });
    expect(parseChord('Ctrl+K')).toMatchObject({ key: 'k', modifiers: 2, text: undefined });
    expect(parseChord('Ctrl+Shift+Alt+Meta+a')).toMatchObject({ modifiers: 2 | 8 | 1 | 4 });
  });

  it('knows the named and function keys', () => {
    expect(parseChord('Enter')).toMatchObject({
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      text: '\r',
    });
    expect(parseChord('shift+tab')).toMatchObject({ code: 'Tab', modifiers: 8 });
    expect(parseChord('Escape')).toMatchObject({ windowsVirtualKeyCode: 27 });
    expect(parseChord('F5')).toMatchObject({ code: 'F5', windowsVirtualKeyCode: 116 });
    expect(parseChord('ArrowDown')).toMatchObject({ windowsVirtualKeyCode: 40 });
    // the space bar's `key` is a space on a real keyboard, on keydown and keyup alike
    expect(parseChord('Space')).toMatchObject({ key: ' ', code: 'Space', text: ' ' });
    expect(parseChord('7')).toMatchObject({ code: 'Digit7', windowsVirtualKeyCode: 55, text: '7' });
  });

  it('reads punctuation by its code name, the question mark and the menu key', () => {
    expect(parseChord('Ctrl+Equal')).toEqual(parseChord('Ctrl+='));
    expect(parseChord('Ctrl+Minus')).toEqual(parseChord('Ctrl+-'));
    expect(parseChord('Slash')).toMatchObject({ key: '/', code: 'Slash', text: '/' });
    expect(parseChord('Ctrl+Backslash')).toEqual(parseChord('Ctrl+\\'));
    // `?` is the slash key with Shift held
    expect(parseChord('?')).toMatchObject({ key: '?', code: 'Slash', modifiers: 8, text: '?' });
    expect(parseChord('ContextMenu')).toMatchObject({
      code: 'ContextMenu',
      windowsVirtualKeyCode: 93,
      text: undefined,
    });
  });

  it('refuses a key it does not know', () => {
    expect(parseChord('Ctrl+Banana')).toEqual({ error: 'unknown key "Banana" in "Ctrl+Banana"' });
    expect(parseChord('')).toMatchObject({ error: expect.any(String) as string });
  });
});

describe('modifierMask', () => {
  it('ORs the bits and names the one it does not know', () => {
    expect(modifierMask(['Ctrl', 'shift'])).toBe(10);
    expect(modifierMask([])).toBe(0);
    expect(modifierMask(['Hyper'])).toEqual({ error: 'unknown modifier "Hyper"' });
  });
});
