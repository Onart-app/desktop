import { describe, expect, it } from 'vitest';

import {
  previewKeyAction,
  previewKeyOf,
  SPACE_TAP_MS,
  spaceReleaseKey,
  isNonActionKey,
} from './preview-keys.ts';

import type { KeyContext } from './preview-keys.ts';

const context = (over: Partial<KeyContext> = {}): KeyContext => ({
  typing: false,
  onButton: false,
  selection: false,
  hasPrevious: true,
  hasNext: true,
  hasPreviousVersion: true,
  hasNextVersion: true,
  zoomed: false,
  phone: false,
  comparing: false,
  ...over,
});

const key = (code: string, init: KeyboardEventInit = {}) =>
  // an arrow's `key` is its name, as a browser sends it; the other keys are read by `code`
  new KeyboardEvent('keydown', { code, key: code.startsWith('Arrow') ? code : '', ...init });

describe('previewKeyOf', () => {
  it('lets a held arrow repeat but fires every other key once per press', () => {
    expect(previewKeyOf(key('KeyD', { repeat: true }), context())).toBeNull();
    expect(previewKeyOf(key('Digit2', { repeat: true }), context())).toBeNull();
    expect(previewKeyOf(key('ArrowRight', { repeat: true }), context())).toBe('next');
  });

  it('leaves a key alone with Alt, Meta or a stray Shift', () => {
    expect(previewKeyOf(key('KeyR', { altKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('KeyR', { metaKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('KeyR', { shiftKey: true }), context())).toBeNull();
    // AltGr is Ctrl+Alt on Windows; Shift+Alt is the folder key only on R
    expect(
      previewKeyOf(key('KeyR', { ctrlKey: true, altKey: true, shiftKey: true }), context()),
    ).toBeNull();
  });

  it('keeps every key, Esc included, away from a text field (the comment cancels its own edit on Esc)', () => {
    expect(previewKeyOf(key('KeyR'), context({ typing: true }))).toBeNull();
    expect(previewKeyOf(key('KeyC'), context({ typing: true }))).toBeNull();
    expect(previewKeyOf(key('Escape'), context({ typing: true }))).toBeNull();
  });

  it('switches «На всю область» on Space', () => {
    expect(previewKeyOf(key('Space'), context())).toBe('full-area');
  });

  it('leaves Space a close on the phone, which has no «На всю область»', () => {
    expect(previewKeyOf(key('Space'), context({ phone: true }))).toBe('close');
  });

  it('closes on Esc', () => {
    expect(previewKeyOf(key('Escape'), context())).toBe('close');
  });

  it('leaves Space to a focused button', () => {
    expect(previewKeyOf(key('Space'), context({ onButton: true }))).toBeNull();
  });

  it('has no arrow where there is no neighbour', () => {
    expect(previewKeyOf(key('ArrowLeft'), context({ hasPrevious: false }))).toBeNull();
    expect(previewKeyOf(key('ArrowRight'), context({ hasNext: false }))).toBeNull();
  });

  it("reads Shift + an arrow as the comparison's fine border step, and lets it repeat", () => {
    const comparing = context({ comparing: true });
    expect(previewKeyOf(key('ArrowLeft', { shiftKey: true }), comparing)).toBe('previous-fine');
    expect(previewKeyOf(key('ArrowRight', { shiftKey: true, repeat: true }), comparing)).toBe(
      'next-fine',
    );
  });

  it("reads Shift + an arrow as a step of the card's main along its history where there is a version to go to, once per press", () => {
    expect(previewKeyOf(key('ArrowLeft', { shiftKey: true }), context())).toBe('previous-version');
    expect(previewKeyOf(key('ArrowRight', { shiftKey: true }), context())).toBe('next-version');
    expect(
      previewKeyOf(key('ArrowLeft', { shiftKey: true }), context({ hasPreviousVersion: false })),
    ).toBeNull();
    expect(
      previewKeyOf(key('ArrowRight', { shiftKey: true }), context({ hasNextVersion: false })),
    ).toBeNull();
    expect(previewKeyOf(key('ArrowRight', { shiftKey: true, repeat: true }), context())).toBeNull();
  });

  it('takes the arrows for the border in a comparison, with or without a neighbour', () => {
    const comparing = context({ comparing: true, hasPrevious: false, hasNext: false });
    expect(previewKeyOf(key('ArrowLeft'), comparing)).toBe('previous');
    expect(previewKeyOf(key('ArrowRight', { repeat: true }), comparing)).toBe('next');
  });

  it('leaves Ctrl+C to the browser while text is selected', () => {
    expect(previewKeyOf(key('KeyC', { ctrlKey: true }), context({ selection: true }))).toBeNull();
  });

  it('lets the frame keys rest in the area mode, and keeps the zoom keys and the Space pan', () => {
    const area = context({ area: true });
    for (const code of ['KeyR', 'KeyT', 'KeyE', 'Delete', 'ArrowRight', 'Escape']) {
      expect(previewKeyOf(key(code), area), code).toBe('rest');
    }
    expect(previewKeyOf(key('Equal'), area)).toBe('zoom-in');
    expect(previewKeyOf(key('Digit0', { shiftKey: true }), area)).toBe('actual');
    // a key the viewer does not read stays unread
    expect(previewKeyOf(key('KeyZ'), area)).toBeNull();
    // the same keys work as before once the mode is off
    expect(previewKeyOf(key('KeyR'), context())).toBe('ref');
  });
});

describe('the zoom keys', () => {
  it('reads Cmd as Ctrl for the chords it has, so a Mac saves and copies', () => {
    expect(previewKeyOf(key('KeyS', { metaKey: true, shiftKey: true }), context())).toBe('save');
    expect(previewKeyOf(key('KeyC', { metaKey: true }), context())).toBe('copy-image');
  });

  it('leaves Alt, Meta and the unlisted combinations to the browser', () => {
    expect(previewKeyOf(key('Digit1', { shiftKey: true, altKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('Equal', { metaKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('Digit1'), context())).toBeNull();
    expect(previewKeyOf(key('KeyF', { shiftKey: true }), context())).toBeNull();
  });

  it('is not taken while the user types', () => {
    for (const code of ['Equal', 'Minus', 'Digit0', 'Digit1', 'KeyF', 'Space']) {
      expect(previewKeyOf(key(code, { shiftKey: true }), context({ typing: true }))).toBeNull();
      expect(previewKeyOf(key(code), context({ typing: true, zoomed: true }))).toBeNull();
    }
    expect(previewKeyOf(key('Equal', { ctrlKey: true }), context({ typing: true }))).toBeNull();
  });

  it('lets a held + or − repeat but not Shift+1 or F', () => {
    expect(previewKeyOf(key('Equal', { repeat: true }), context())).toBe('zoom-in');
    expect(previewKeyOf(key('Minus', { repeat: true }), context())).toBe('zoom-out');
    expect(previewKeyOf(key('Equal', { repeat: true, ctrlKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('Digit1', { repeat: true, shiftKey: true }), context())).toBeNull();
    expect(previewKeyOf(key('KeyF', { repeat: true }), context())).toBeNull();
  });
});

describe('Space on a zoomed picture', () => {
  it('arms a pan (hold) when zoomed, also on its repeats', () => {
    expect(previewKeyOf(key('Space'), context({ zoomed: true }))).toBe('hold');
    expect(previewKeyOf(key('Space', { repeat: true }), context({ zoomed: true }))).toBe('hold');
    expect(previewKeyOf(key('Space', { repeat: true }), context())).toBeNull();
  });
});

describe('spaceReleaseKey', () => {
  it('switches «На всю область» on a quick release with no drag', () => {
    expect(spaceReleaseKey(0, false)).toBe('full-area');
    expect(spaceReleaseKey(SPACE_TAP_MS - 1, false)).toBe('full-area');
  });

  it('does nothing after a hold of 400 ms or more, or after a drag', () => {
    expect(spaceReleaseKey(SPACE_TAP_MS, false)).toBeNull();
    expect(spaceReleaseKey(1200, false)).toBeNull();
    expect(spaceReleaseKey(100, true)).toBeNull();
  });
});

describe('previewKeyAction', () => {
  it('names the menu action of an action key, «Деталізувати» being detail', () => {
    expect(previewKeyAction('refine')).toBe('detail');
    expect(previewKeyAction('trash')).toBe('trash');
    expect(isNonActionKey('trash')).toBe(false);
  });
});
