import { describe, expect, it } from 'vitest';

import { isDoubleTap } from './double-tap.ts';

describe('isDoubleTap', () => {
  it('needs two taps close in time and place', () => {
    const tap = { t: 1000, x: 100, y: 100 };
    expect(isDoubleTap(null, tap)).toBe(false);
    expect(isDoubleTap(tap, { t: 1300, x: 110, y: 105 })).toBe(true);
    expect(isDoubleTap(tap, { t: 1301, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(tap, { t: 1100, x: 140, y: 100 })).toBe(false);
  });
});
