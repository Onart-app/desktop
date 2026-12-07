import { describe, expect, it } from 'vitest';

import { navStep, stepTo } from './nav-keys.ts';

const press = (
  key: string,
  mods: Partial<Record<'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey', boolean>> = {},
) => ({
  key,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe('navStep', () => {
  it('reads ↓ and ↑ and nothing else', () => {
    expect(navStep(press('ArrowDown'))).toBe(1);
    expect(navStep(press('ArrowUp'))).toBe(-1);
    expect(navStep(press('ArrowLeft'))).toBe(0);
    expect(navStep(press('Enter'))).toBe(0);
  });

  it('leaves an arrow with a modifier to the browser', () => {
    for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey'] as const) {
      expect(navStep(press('ArrowDown', { [mod]: true })), mod).toBe(0);
    }
  });
});

describe('stepTo', () => {
  it('moves one row and stops at both ends', () => {
    expect(stepTo(3, 0, 1)).toBe(1);
    expect(stepTo(3, 2, 1)).toBe(2);
    expect(stepTo(3, 1, -1)).toBe(0);
    expect(stepTo(3, 0, -1)).toBe(0);
  });

  it('starts at the first row when none had focus (↓), or stays there (↑)', () => {
    expect(stepTo(3, -1, 1)).toBe(0);
    expect(stepTo(3, -1, -1)).toBe(0);
  });
});
