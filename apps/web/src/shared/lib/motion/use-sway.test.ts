import { describe, expect, it } from 'vitest';

import { chase, SWAY_ORBIT, swayOrbit } from './use-sway.ts';

describe('the sway', () => {
  it('drifts on a slow orbit that closes after one turn and never leaves -1 to 1', () => {
    expect(swayOrbit(SWAY_ORBIT).x).toBeCloseTo(swayOrbit(0).x, 6);
    expect(swayOrbit(SWAY_ORBIT).y).toBeCloseTo(swayOrbit(0).y, 6);
    for (let t = 0; t < SWAY_ORBIT; t += 1000) {
      const { x, y } = swayOrbit(t);
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
    }
  });

  it('chases its target the same distance in the same time at any frame rate', () => {
    const target = { x: 1, y: -1 };
    let slow = { x: 0, y: 0 };
    let fast = { x: 0, y: 0 };
    slow = chase(slow, target, 160);
    for (let step = 0; step < 10; step++) {
      fast = chase(fast, target, 16);
    }
    expect(fast.x).toBeCloseTo(slow.x, 6);
    expect(fast.y).toBeCloseTo(slow.y, 6);
    expect(slow.x).toBeGreaterThan(0);
    expect(slow.x).toBeLessThan(1);
  });
});
