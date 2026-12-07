import { describe, expect, it } from 'vitest';

import { SPACE_TAP_MS, spaceRelease, stageKeyOf } from './stage-keys.ts';

import type { StageKey, StageKeyContext } from './stage-keys.ts';

const context = (over: Partial<StageKeyContext> = {}): StageKeyContext => ({
  zoomed: false,
  onButton: false,
  ...over,
});

const key = (code: string, init: KeyboardEventInit = {}) =>
  // an arrow's `key` is its name, as a browser sends it; the other keys are read by `code`
  new KeyboardEvent('keydown', { code, key: code.startsWith('Arrow') ? code : '', ...init });

describe('stageKeyOf', () => {
  it('maps the leave, step and zoom keys, the browser zoom chords included', () => {
    const plain: Record<string, StageKey> = {
      Escape: 'close',
      Space: 'close',
      ArrowLeft: 'previous',
      ArrowRight: 'next',
      Equal: 'zoom-in',
      NumpadAdd: 'zoom-in',
      Minus: 'zoom-out',
      NumpadSubtract: 'zoom-out',
    };
    for (const [code, expected] of Object.entries(plain)) {
      expect(stageKeyOf(key(code), context()), code).toBe(expected);
    }
    expect(stageKeyOf(key('Equal', { shiftKey: true }), context())).toBe('zoom-in');
    expect(stageKeyOf(key('Digit1', { shiftKey: true }), context())).toBe('fit');
    expect(stageKeyOf(key('Digit0', { shiftKey: true }), context())).toBe('actual');
  });

  it('leaves the Ctrl zoom chords to the window, which owns them', () => {
    for (const code of ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0']) {
      expect(stageKeyOf(key(code, { ctrlKey: true }), context()), code).toBeNull();
    }
    expect(stageKeyOf(key('Equal', { ctrlKey: true, shiftKey: true }), context())).toBeNull();
  });

  it('leaves Alt, Meta, AltGr and the unlisted combinations to the browser', () => {
    expect(stageKeyOf(key('Equal', { altKey: true }), context())).toBeNull();
    expect(stageKeyOf(key('Equal', { metaKey: true }), context())).toBeNull();
    expect(stageKeyOf(key('Equal', { ctrlKey: true, altKey: true }), context())).toBeNull();
    expect(stageKeyOf(key('Digit1'), context())).toBeNull();
    expect(stageKeyOf(key('Digit0'), context())).toBeNull();
    expect(stageKeyOf(key('KeyF'), context())).toBeNull();
    expect(stageKeyOf(key('Escape', { shiftKey: true }), context())).toBeNull();
    expect(stageKeyOf(key('Space', { ctrlKey: true }), context())).toBeNull();
  });

  it('lets a held arrow or zoom key repeat but fires everything else once per press', () => {
    expect(stageKeyOf(key('ArrowRight', { repeat: true }), context())).toBe('next');
    expect(stageKeyOf(key('Equal', { repeat: true }), context())).toBe('zoom-in');
    expect(stageKeyOf(key('Digit1', { shiftKey: true, repeat: true }), context())).toBeNull();
    expect(stageKeyOf(key('Space', { repeat: true }), context())).toBeNull();
  });

  it('turns Space into a pan hold on a zoomed picture, repeats included, and Esc stays close', () => {
    expect(stageKeyOf(key('Space'), context({ zoomed: true }))).toBe('hold');
    expect(stageKeyOf(key('Space', { repeat: true }), context({ zoomed: true }))).toBe('hold');
    expect(stageKeyOf(key('Escape'), context({ zoomed: true }))).toBe('close');
  });

  it('leaves Space to a focused button either way, but not Esc', () => {
    expect(stageKeyOf(key('Space'), context({ onButton: true }))).toBeNull();
    expect(stageKeyOf(key('Space'), context({ onButton: true, zoomed: true }))).toBeNull();
    expect(stageKeyOf(key('Escape'), context({ onButton: true }))).toBe('close');
  });
});

describe('spaceRelease', () => {
  it('closes on a quick release with no drag', () => {
    expect(spaceRelease(0, false)).toBe('close');
    expect(spaceRelease(SPACE_TAP_MS - 1, false)).toBe('close');
  });

  it('does nothing after a hold of 400 ms or more, or after a drag', () => {
    expect(spaceRelease(SPACE_TAP_MS, false)).toBeNull();
    expect(spaceRelease(100, true)).toBeNull();
  });
});
