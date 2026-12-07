import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  comparesVersion,
  drawsLine,
  extendsSelection,
  savesComment,
  sizesBrush,
  togglesSelection,
} from './gesture-keys.ts';
import {
  chordOfEvent,
  platformKeys,
  setSingleLetterKeys,
  SHORTCUTS,
  shortcutKeys,
  shortcutOf,
  shortcutPressed,
  shortcutsOfTab,
} from './shortcuts.ts';
import { setLanguage } from '../i18n/index.ts';
import { useKeysUsed } from './used-keys.ts';

import type { Keycaps } from './shortcuts.ts';

/** A keydown of the given physical key, character and modifiers. */
const press = (
  code: string,
  mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {},
  key = '',
) => ({
  code,
  key,
  ctrlKey: mods.ctrl === true,
  shiftKey: mods.shift === true,
  altKey: mods.alt === true,
  metaKey: mods.meta === true,
});

describe('the shortcuts list', () => {
  it('gives every handler, the local ones included, each chord once: a press names one row', () => {
    const seen = new Set<string>();
    for (const row of SHORTCUTS) {
      for (const [handler, chords] of Object.entries(row.chords)) {
        for (const chord of chords) {
          expect(seen.has(`${handler} ${chord}`), `${handler} ${chord}`).toBe(false);
          seen.add(`${handler} ${chord}`);
        }
      }
    }
  });

  it('looks keycaps up by id and refuses a name it does not know', () => {
    expect(shortcutKeys('generate.run')).toBe('Ctrl+Enter');
    expect(shortcutKeys('frame.reveal')).toBe('Shift+Alt+R');
    expect(() => shortcutKeys('nope')).toThrow('no shortcut nope');
  });
});

describe('chordOfEvent', () => {
  it('spells Ctrl and Shift in the list order', () => {
    expect(chordOfEvent(press('KeyS', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+KeyS');
  });

  it('counts Cmd as Ctrl', () => {
    expect(chordOfEvent(press('KeyS', { meta: true }))).toBe('Ctrl+KeyS');
  });
});

describe('shortcutOf', () => {
  it('names the row a plain key of the handler belongs to', () => {
    expect(shortcutOf(press('KeyR'), 'gallery')).toBe('frame.ref');
  });

  it('gives null for a key the handler does not read, and for a stray modifier', () => {
    expect(shortcutOf(press('KeyW'), 'gallery')).toBeNull();
    expect(shortcutOf(press('KeyR', { shift: true }), 'gallery')).toBeNull();
  });

  it('matches the character a row names when the chord does not match', () => {
    expect(shortcutOf(press('Digit7', { shift: true }, '?'), 'sheet')).toBe('window.sheet');
  });
});

describe('the area mode’s pointer gestures', () => {
  const mods = (init: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>>) => ({
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  });

  it('reads Ctrl or Cmd alone as the brush size and Shift alone as the straight line', () => {
    expect(sizesBrush(mods({ ctrlKey: true }))).toBe(true);
    expect(sizesBrush(mods({ metaKey: true }))).toBe(true);
    expect(sizesBrush(mods({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(sizesBrush(mods({}))).toBe(false);
    expect(drawsLine(mods({ shiftKey: true }))).toBe(true);
    expect(drawsLine(mods({ shiftKey: true, altKey: true }))).toBe(false);
    expect(drawsLine(mods({ shiftKey: true, ctrlKey: true }))).toBe(false);
    expect(drawsLine(mods({}))).toBe(false);
  });
});

describe('the platform table', () => {
  it('names Ctrl as Cmd and Del as Backspace on an Apple platform, and changes nothing elsewhere', () => {
    expect(platformKeys('Ctrl+Shift+S', true)).toBe('Cmd+Shift+S');
    expect(platformKeys('Shift+Del', true)).toBe('Shift+Backspace');
    expect(platformKeys('Ctrl+\\', true)).toBe('Cmd+\\');
    expect(platformKeys('Alt', true)).toBe('Option');
    expect(platformKeys('Ctrl+Shift+S', false)).toBe('Ctrl+Shift+S');
  });

  it('reads an Apple keyboard’s Backspace as the list’s Del, one row either way', () => {
    expect(chordOfEvent(press('Backspace'), true)).toBe('Delete');
    expect(chordOfEvent(press('Backspace'), false)).toBe('Backspace');
    expect(chordOfEvent(press('Delete'), true)).toBe('Delete');
  });
});

describe('the keys used so far', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('remembers a shortcut once the handler that acts on it hears a press, and not a held key’s repeat', () => {
    shortcutPressed({ ...press('KeyG'), repeat: true }, 'memory');
    expect(useKeysUsed().value.has('memory.toggle')).toBe(false);
    shortcutPressed(press('KeyG'), 'memory');
    expect(useKeysUsed().value.has('memory.toggle')).toBe(true);
    expect(JSON.parse(localStorage.getItem('onart.keys-used') ?? '[]')).toContain('memory.toggle');
  });

  it('is not marked by a probe: shortcutOf only names the row', () => {
    expect(shortcutOf(press('KeyG'), 'memory')).toBe('memory.toggle');
    expect(useKeysUsed().value.has('memory.toggle')).toBe(false);
  });

  it('starts empty on a fresh page, whatever an earlier page was pressed', () => {
    shortcutPressed(press('KeyG'), 'memory');
    localStorage.clear();
    setActivePinia(createPinia());
    expect(useKeysUsed().value.size).toBe(0);
  });
});

describe('the keys window’s tabs', () => {
  const ids = (tab: string): string[] => shortcutsOfTab(tab, 'frame').map((row) => row.id);

  it('lists a frame key in the tabs whose handler acts on it', () => {
    expect(ids('gallery')).toEqual(
      expect.arrayContaining(['frame.keep-only', 'frame.to-start', 'frame.to-end']),
    );
    expect(ids('preview')).not.toContain('frame.keep-only');
    expect(ids('preview')).not.toContain('frame.to-start');
    expect(ids('preview')).not.toContain('frame.to-end');
    expect(ids('preview')).toEqual(
      expect.arrayContaining(['frame.ref', 'frame.move', 'frame.trash']),
    );
  });

  it('lists a group whole on a tab with no handlers', () => {
    expect(shortcutsOfTab('general', 'queue').length).toBeGreaterThan(0);
  });
});

describe('the one-letter keys switch', () => {
  afterEach(() => {
    setSingleLetterKeys(true);
  });

  it('turns every key of one letter or digit with no modifier off, in the handlers and in every display, and no other', () => {
    setSingleLetterKeys(false);
    // the handlers: a letter and a digit do nothing, the chords with a modifier and the named keys still act
    expect(shortcutOf(press('KeyR'), 'gallery')).toBeNull();
    expect(shortcutOf(press('Digit2'), 'gallery')).toBeNull();
    expect(shortcutOf(press('KeyQ'), 'queue')).toBeNull();
    expect(shortcutOf(press('KeyE', { shift: true }), 'gallery')).toBe('frame.inpaint');
    expect(shortcutOf(press('KeyA', { ctrl: true }), 'gallery')).toBe('gallery.select-all');
    expect(shortcutOf(press('Delete'), 'project-item')).toBe('gallery.trash-project');
    expect(shortcutOf(press('BracketLeft'), 'mask')).toBe('mask.smaller');
    // the displays: no keycap, no row in the keys window
    expect(shortcutKeys('frame.ref')).toBe('');
    expect(shortcutKeys('frame.save')).toBe('Ctrl+Shift+S');
    expect(shortcutsOfTab('gallery', 'frame').map((row) => row.id)).not.toContain('frame.ref');
    expect(shortcutsOfTab('gallery', 'frame').map((row) => row.id)).toContain('frame.save');

    setSingleLetterKeys(true);
    expect(shortcutOf(press('KeyR'), 'gallery')).toBe('frame.ref');
    expect(shortcutKeys('frame.ref')).toBe('R');
  });
});

describe('the history’s Ctrl+click', () => {
  const click = (
    init: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>>,
  ) => ({
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  });

  it('reads Ctrl or Cmd alone as the comparison of a version', () => {
    expect(comparesVersion(click({ ctrlKey: true }))).toBe(true);
    expect(comparesVersion(click({ metaKey: true }))).toBe(true);
    expect(comparesVersion(click({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(comparesVersion(click({}))).toBe(false);
  });
});

describe('the pointer gestures of the keys window', () => {
  it('gives a modifier gesture no chord for a handler to read', () => {
    for (const row of SHORTCUTS.filter((one) => one.gesture === true)) {
      expect(Object.values(row.chords).flat(), row.id).toEqual([]);
    }
  });

  it('reads the modifier the way each handler did: Ctrl or Cmd toggles, Shift ranges, Ctrl+Enter saves a comment', () => {
    const none = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
    expect(togglesSelection({ ...none, ctrlKey: true })).toBe(true);
    expect(togglesSelection({ ...none, metaKey: true })).toBe(true);
    const shifted = { ...none, shiftKey: true };
    expect(togglesSelection(shifted)).toBe(false);
    expect(extendsSelection(shifted)).toBe(true);
    expect(savesComment({ ...none, key: 'Enter', metaKey: true })).toBe(true);
    expect(savesComment({ ...none, key: 'Enter' })).toBe(false);
    expect(savesComment({ ...none, key: 'a', ctrlKey: true })).toBe(false);
  });
});

describe('the keycaps type', () => {
  it('takes keycaps from the table only: a string typed by hand is no Keycaps', () => {
    // @ts-expect-error a literal is not what `shortcutKeys` gives: add a row to SHORTCUTS and read it by its id
    const typed: Keycaps = 'Ctrl+Z';
    const fromTable: Keycaps = shortcutKeys('window.act-undo');
    expect(fromTable).toBe(typed);
  });
});

describe('the words of the keys sheet', () => {
  afterEach(async () => {
    await setLanguage('uk', ['uk-UA']);
  });

  it('gives every row a label of its own in both languages, and the sheet follows the switch', async () => {
    for (const row of SHORTCUTS) {
      expect(row.label, row.id).not.toBe(row.id);
    }
    const before = SHORTCUTS.map((row) => row.label);
    await setLanguage('en', ['en-US']);
    const after = SHORTCUTS.map((row) => row.label);
    expect(after.every((label, at) => label !== before[at] || /^[\x20-\x7e]+$/.test(label))).toBe(
      true,
    );
    expect(after.some((label) => /\p{Script=Cyrillic}/u.test(label))).toBe(false);
    expect(SHORTCUTS.find((row) => row.id === 'gallery.select-toggle')?.keys).toBe('Ctrl+click');
  });
});
