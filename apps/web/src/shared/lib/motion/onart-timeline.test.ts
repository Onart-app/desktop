import { describe, expect, it } from 'vitest';

import { INTRO_END, INTRO_GEOMETRY, introFrame } from './onart-timeline.ts';

describe('introFrame', () => {
  it('is a pure function of time and the end frame is final', () => {
    expect(introFrame(1234.5)).toEqual(introFrame(1234.5));
    expect(introFrame(INTRO_END)).toEqual({ t: INTRO_END, final: true });
    expect(introFrame(INTRO_END + 5000)).toEqual({ t: INTRO_END, final: true });
  });

  it('dims the track as it opens under the option, and not otherwise', () => {
    const plain = introFrame(1500);
    const dim = introFrame(1500, { dim: true });
    if (plain.final || dim.final) {
      throw new Error('final too early');
    }
    expect(plain.bodyOpacity).toBe(1);
    expect(dim.bodyOpacity).toBeCloseTo(INTRO_GEOMETRY.dim, 6);
  });
});
