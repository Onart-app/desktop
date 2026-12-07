import { describe, expect, it } from 'vitest';

import { scrollDelta } from './ref-circles.ts';

describe('scrollDelta', () => {
  const view = { left: 100, right: 300 };

  it('moves a row just far enough to bring a square and its ring into sight, and leaves one in sight alone', () => {
    expect(scrollDelta({ left: 120, right: 180 }, view, 4)).toBe(0);
    expect(scrollDelta({ left: 280, right: 340 }, view, 4)).toBe(44);
    expect(scrollDelta({ left: 60, right: 120 }, view, 4)).toBe(-44);
  });
});
