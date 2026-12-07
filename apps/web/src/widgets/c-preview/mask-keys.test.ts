import { describe, expect, it } from 'vitest';

import { spaceHeld, toolInForce, wheelHeld } from './mask-keys.ts';

describe('the tool in force', () => {
  it('is the chosen one, turned the other way while Alt is held, and a stroke keeps the tool it began with', () => {
    expect(toolInForce('brush', false)).toBe('brush');
    expect(toolInForce('brush', true)).toBe('eraser');
    expect(toolInForce('eraser', true)).toBe('brush');
    expect(toolInForce('eraser', false)).toBe('eraser');
    // Alt pressed or let go mid-stroke changes nothing for it
    expect(toolInForce('brush', false, 'eraser')).toBe('eraser');
    expect(toolInForce('brush', true, 'brush')).toBe('brush');
  });

  it('is the hand while one is held or chosen, Alt turns it into nothing, and a stroke still keeps its tool', () => {
    expect(toolInForce('brush', false, null, true)).toBe('hand');
    expect(toolInForce('eraser', true, null, true)).toBe('hand');
    expect(toolInForce('hand', false)).toBe('hand');
    expect(toolInForce('hand', true)).toBe('hand');
    // Space pressed mid-stroke waits for the stroke's end
    expect(toolInForce('brush', false, 'brush', true)).toBe('brush');
  });
});

describe('the Space hold of the hand', () => {
  const key = (type: string, code = 'Space') => ({ type, code, key: code === 'Space' ? ' ' : 'b' });

  it('starts on its keydown, ends on its keyup, and ignores every other key', () => {
    expect(spaceHeld(false, key('keydown'), false)).toBe(true);
    expect(spaceHeld(true, key('keydown'), false)).toBe(true);
    expect(spaceHeld(true, key('keyup'), false)).toBe(false);
    expect(spaceHeld(true, key('keydown', 'KeyB'), false)).toBe(true);
    expect(spaceHeld(false, key('keydown', 'KeyB'), false)).toBe(false);
  });

  it('is not started in a text field or on a button, and a keyup there still lets go', () => {
    expect(spaceHeld(false, key('keydown'), true)).toBe(false);
    expect(spaceHeld(true, key('keyup'), true)).toBe(false);
  });
});

describe('the wheel button hold of the hand', () => {
  const pointer = (type: string, button: number, buttons: number) => ({ type, button, buttons });

  it('starts with the middle button pressed on the stage, not elsewhere and not by another button', () => {
    expect(wheelHeld(false, pointer('pointerdown', 1, 4), true)).toBe(true);
    expect(wheelHeld(false, pointer('pointerdown', 1, 4), false)).toBe(false);
    expect(wheelHeld(false, pointer('pointerdown', 0, 1), true)).toBe(false);
  });

  it('ends at the first event that finds the button up', () => {
    expect(wheelHeld(true, pointer('pointermove', 0, 4), true)).toBe(true);
    expect(wheelHeld(true, pointer('pointerdown', 0, 5), true)).toBe(true);
    expect(wheelHeld(true, pointer('pointerup', 1, 0), true)).toBe(false);
    expect(wheelHeld(true, pointer('pointermove', 0, 0), true)).toBe(false);
  });
});
