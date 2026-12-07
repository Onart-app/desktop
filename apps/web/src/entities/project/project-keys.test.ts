import { describe, expect, it } from 'vitest';

import { auditHandler, chordEvent } from '../../testing/shortcut-audit.ts';
import { keyboardFocusFlag, projectKey, projectListKey } from './project-keys.ts';

describe('the project row against the shortcuts list', () => {
  it('reads F2, Del and Shift+Del, and nothing else', () => {
    auditHandler('project-item', projectKey, {
      F2: 'rename',
      Delete: 'trash',
      'Shift+Delete': 'purge',
    });
  });

  it('does not repeat an act while the key is held', () => {
    const held = new KeyboardEvent('keydown', {
      ...{ code: 'Delete', key: 'Delete' },
      repeat: true,
    });
    expect(projectKey(held)).toBeNull();
    expect(projectKey(chordEvent('Delete'))).toBe('trash');
  });
});

describe('the project list’s keys', () => {
  const press = (init: Partial<KeyboardEventInit> & { key: string }) =>
    projectListKey(new KeyboardEvent('keydown', { code: 'KeyA', ...init }));

  it('walks with the arrows, Home and End, and searches by a typed character', () => {
    expect(press({ key: 'ArrowDown', code: 'ArrowDown' })).toEqual({ kind: 'move', move: 'down' });
    expect(press({ key: 'Home', code: 'Home' })).toEqual({ kind: 'move', move: 'home' });
    // a letter of another alphabet is a search letter too: the key is data, held outside the assertion
    const cyrillic = 'п';
    expect(press({ key: cyrillic })).toEqual({ kind: 'letter', letter: cyrillic });
  });

  it('leaves a chord, a space, a left or right arrow and any other key', () => {
    expect(press({ key: 'a', ctrlKey: true })).toBeNull();
    expect(press({ key: 'a', altKey: true })).toBeNull();
    expect(press({ key: 'ArrowDown', code: 'ArrowDown', shiftKey: true })).toBeNull();
    expect(press({ key: ' ', code: 'Space' })).toBeNull();
    expect(press({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBeNull();
    expect(press({ key: 'Escape', code: 'Escape' })).toBeNull();
  });

  it('counts an arrow and a letter as keys that move the focus, so Del still waits for the keyboard', () => {
    const flag = keyboardFocusFlag();
    flag.keyup({ code: 'ArrowDown' });
    expect(flag.active()).toBe(true);
    flag.focusout();
    flag.keyup({ code: 'KeyB' });
    expect(flag.active()).toBe(true);
  });
});

describe('the keyboard focus flag of a project row', () => {
  it('is set only by the keyup of Tab, and ends when the focus leaves', () => {
    const flag = keyboardFocusFlag();
    expect(flag.active()).toBe(false);
    flag.keyup({ code: 'Delete' });
    flag.keyup({ code: 'Enter' });
    expect(flag.active()).toBe(false);
    flag.keyup({ code: 'Tab' });
    expect(flag.active()).toBe(true);
    flag.focusout();
    expect(flag.active()).toBe(false);
  });
});
