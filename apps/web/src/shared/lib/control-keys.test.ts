import { describe, expect, it } from 'vitest';

import { rowFocusTarget } from './control-keys.ts';

describe('rowFocusTarget', () => {
  it('steps with the arrows and stops at the ends', () => {
    expect(rowFocusTarget('down', 1, 4)).toBe(2);
    expect(rowFocusTarget('down', 3, 4)).toBe(3);
    expect(rowFocusTarget('up', 1, 4)).toBe(0);
    expect(rowFocusTarget('up', 0, 4)).toBe(0);
  });

  it('jumps with Home and End, and enters the list from outside at the end the arrow points to', () => {
    expect(rowFocusTarget('home', 2, 4)).toBe(0);
    expect(rowFocusTarget('end', 0, 4)).toBe(3);
    expect(rowFocusTarget('down', -1, 4)).toBe(0);
    expect(rowFocusTarget('up', -1, 4)).toBe(3);
  });

  it('answers nothing for another key or an empty list', () => {
    expect(rowFocusTarget(null, 1, 4)).toBeNull();
    expect(rowFocusTarget('down', -1, 0)).toBeNull();
  });
});
