import { describe, expect, it } from 'vitest';

import { chordEvent } from '../../testing/shortcut-audit.ts';
import { passesToHistory, settingsModalKey } from './modal-keys.ts';

describe('settingsModalKey', () => {
  it('traps Tab and Shift+Tab', () => {
    expect(settingsModalKey(chordEvent('Tab'))).toBe('trap');
    expect(settingsModalKey(chordEvent('Shift+Tab'))).toBe('trap');
  });

  it('closes on Esc and on Ctrl+, , and keeps the browser from saving the page on Ctrl+S', () => {
    expect(settingsModalKey(chordEvent('Escape'))).toBe('close');
    expect(settingsModalKey(chordEvent('Ctrl+Comma'))).toBe('close');
    expect(settingsModalKey(chordEvent('Ctrl+KeyS'))).toBe('block');
  });

  it('leaves Esc to a field that took it first', () => {
    const press = chordEvent('Escape');
    press.preventDefault();
    expect(settingsModalKey(press)).toBeNull();
  });

  it('has no opinion on the keys of the page behind (they only stop at the window)', () => {
    for (const chord of ['Space', 'KeyP', 'Ctrl+Enter', 'Ctrl+Backslash', 'Delete']) {
      expect(settingsModalKey(chordEvent(chord)), chord).toBeNull();
    }
  });
});

describe('passesToHistory', () => {
  it('lets the action history keys through the window, and stops everything else as before', () => {
    for (const chord of ['Ctrl+KeyZ', 'Ctrl+Shift+KeyZ', 'Ctrl+KeyY']) {
      expect(passesToHistory(chordEvent(chord)), chord).toBe(true);
    }
    for (const chord of ['KeyZ', 'Ctrl+KeyS', 'Ctrl+Backslash', 'Delete']) {
      expect(passesToHistory(chordEvent(chord)), chord).toBe(false);
    }
  });
});
