import { describe, expect, it } from 'vitest';

import { cubicBezier } from './bezier.ts';
import { INTRO_EASE } from './onart-timeline.ts';

describe('cubicBezier', () => {
  it('answers 0 at and below 0, 1 at and above 1, and carries its four numbers', () => {
    const ease = cubicBezier(0.4, 0, 0.25, 1);
    expect([ease(-1), ease(0), ease(1), ease(2)]).toEqual([0, 0, 1, 1]);
    expect(ease.points).toEqual([0.4, 0, 0.25, 1]);
  });

  it('matches CSS `ease` at the middle (0.8024) and the identity of the straight curve', () => {
    expect(cubicBezier(0.25, 0.1, 0.25, 1)(0.5)).toBeCloseTo(0.8024, 4);
    const straight = cubicBezier(1 / 3, 1 / 3, 2 / 3, 2 / 3);
    for (const x of [0.1, 0.37, 0.5, 0.9]) {
      expect(straight(x)).toBeCloseTo(x, 5);
    }
  });

  it('is symmetric for a symmetric curve', () => {
    const blink = cubicBezier(0.37, 0, 0.63, 1);
    expect(blink(0.5)).toBeCloseTo(0.5, 6);
    expect(blink(0.2) + blink(0.8)).toBeCloseTo(1, 6);
  });

  it('falls back to bisection where the slope is too flat for Newton, and still lands on the curve', () => {
    // x(t) = t^3, y(t) = 3(1 - t)t^2 + t^3: at x = 1e-4 the slope is 3e-8, under Newton's floor
    const flat = cubicBezier(0, 0, 0, 1);
    const x = 1e-4;
    const t = Math.cbrt(x);
    expect(flat(x)).toBeCloseTo(3 * (1 - t) * t * t + t ** 3, 4);
  });

  it('never goes backwards on any curve of the intro, and each is its own curve', () => {
    const curves = Object.values(INTRO_EASE);
    for (const ease of curves) {
      let previous = 0;
      for (let i = 1; i <= 200; i++) {
        const y = ease(i / 200);
        expect(y).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = y;
      }
      expect(previous).toBeCloseTo(1, 9);
    }
    expect(new Set(curves.map((ease) => ease.points.join())).size).toBe(curves.length);
  });
});
