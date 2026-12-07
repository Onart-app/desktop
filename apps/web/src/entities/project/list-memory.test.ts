import { describe, expect, it } from 'vitest';

import { recalledListScroll, rememberListScroll } from './list-memory.ts';

describe('the project list’s scroll memory', () => {
  it('gives each workspace the place its list was left at, and nothing for one never scrolled', () => {
    expect(recalledListScroll('wsp_0000000001')).toBeUndefined();
    rememberListScroll('wsp_0000000001', 320);
    rememberListScroll('wsp_0000000002', 40);
    rememberListScroll('wsp_0000000001', 360);

    expect(recalledListScroll('wsp_0000000001')).toBe(360);
    expect(recalledListScroll('wsp_0000000002')).toBe(40);
  });
});
