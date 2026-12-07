import { describe, expect, it } from 'vitest';

import { useAltHeld, useShiftHeld } from './shift-state.ts';

const key = (type: 'keydown' | 'keyup', shiftKey: boolean): void => {
  window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', shiftKey, bubbles: true }));
};

describe('useShiftHeld', () => {
  it('follows a key, the pointer, a right click and a click, and lets go when the window loses the keys', () => {
    const shift = useShiftHeld();
    expect(shift.value).toBe(false);

    key('keydown', true);
    expect(shift.value).toBe(true);
    key('keyup', false);
    expect(shift.value).toBe(false);

    // a right click made with Shift down opens a menu that must already know it
    window.dispatchEvent(new MouseEvent('contextmenu', { shiftKey: true, bubbles: true }));
    expect(shift.value).toBe(true);
    window.dispatchEvent(new MouseEvent('pointermove', { shiftKey: false, bubbles: true }));
    expect(shift.value).toBe(false);
    window.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));
    expect(shift.value).toBe(true);

    window.dispatchEvent(new Event('blur'));
    expect(shift.value).toBe(false);
  });

  it('is one state for every reader and listens once', () => {
    const first = useShiftHeld();
    const second = useShiftHeld();
    key('keydown', true);
    expect([first.value, second.value]).toEqual([true, true]);
    key('keyup', false);
  });

  it('sees an event whose target stops it, because it listens in the capture phase', () => {
    const shift = useShiftHeld();
    const button = document.createElement('button');
    button.addEventListener('keydown', (event) => {
      event.stopPropagation();
    });
    document.body.append(button);
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }),
    );
    expect(shift.value).toBe(true);
    key('keyup', false);
    button.remove();
  });
});

describe('useAltHeld', () => {
  it('follows Alt through a key and the pointer and lets go when the window loses the keys, apart from Shift', () => {
    const alt = useAltHeld();
    const shift = useShiftHeld();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true }));
    expect([alt.value, shift.value]).toEqual([true, false]);
    window.dispatchEvent(new MouseEvent('pointermove', { altKey: true, bubbles: true }));
    expect(alt.value).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(alt.value).toBe(false);
  });
});
