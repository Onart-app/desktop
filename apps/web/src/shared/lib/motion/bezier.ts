/** A cubic-Bézier easing: progress 0..1 in, eased progress out, with the four numbers it was made from. */
export type Easing = ((x: number) => number) & {
  readonly points: readonly [number, number, number, number];
};

/**
 * The CSS `cubic-bezier(x1, y1, x2, y2)` curve as a function (every move of the studio has its own, never linear).
 * Solved for `x` by Newton's steps (at most 8) with a bisection (60 steps) when the slope is too flat to trust; below 0
 * it answers 0, above 1 it answers 1. Ported exactly from the motion studio's `core.js`.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const bx = (t: number): number => {
    const u = 1 - t;
    return 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t;
  };
  const by = (t: number): number => {
    const u = 1 - t;
    return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
  };
  const dbx = (t: number): number => {
    const u = 1 - t;
    return 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2);
  };
  // Newton's steps from t = x; undefined when the slope is too flat to trust or t leaves [0, 1]
  const newton = (x: number): number | undefined => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = bx(t) - x;
      if (Math.abs(e) < 1e-7) {
        return t;
      }
      const slope = dbx(t);
      if (Math.abs(slope) < 1e-6) {
        return undefined;
      }
      t -= e / slope;
      if (t < 0 || t > 1) {
        return undefined;
      }
    }
    return undefined;
  };
  const bisect = (x: number): number => {
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 60; i++) {
      const v = bx(t);
      if (Math.abs(v - x) < 1e-7) {
        break;
      }
      if (v < x) {
        lo = t;
      } else {
        hi = t;
      }
      t = (lo + hi) / 2;
    }
    return t;
  };
  const ease = (x: number): number => {
    if (x <= 0) {
      return 0;
    }
    if (x >= 1) {
      return 1;
    }
    return by(newton(x) ?? bisect(x));
  };
  return Object.assign(ease, { points: [x1, y1, x2, y2] as const });
}
