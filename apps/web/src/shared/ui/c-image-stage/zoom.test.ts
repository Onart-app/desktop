import { describe, expect, it } from 'vitest';

import {
  canStep,
  carryOver,
  clampPan,
  doubleClickScale,
  fitScale,
  fitted,
  isActual,
  isFit,
  KEY_STEP,
  LINE_PX,
  levelPercent,
  MAX_LEVEL,
  panBy,
  pinchTo,
  resized,
  scaleLimits,
  screenBox,
  settled,
  stepScale,
  toImage,
  WHEEL_STEP_MAX,
  WHEEL_ZOOM_PX,
  wheelDelta,
  wheelFactor,
  zoomTo,
} from './zoom.ts';

import type { Size, View, Zoom } from './zoom.ts';

/** A 1000 × 600 view with 40 px of room on the sides and 20 px above and below. */
const VIEW: View = { width: 1000, height: 600, insetX: 40, insetY: 20 };
const LANDSCAPE: Size = { width: 2000, height: 1000 };

/** The scene of a picture in a view on a screen of this ratio. */
const scene = (image: Size, view: View = VIEW, dpr = 1) => ({ image, view, dpr });

/** The image point under a view point. */
const imageAt = (zoom: Zoom, x: number, y: number) => toImage(zoom, { x, y });

describe('fitScale', () => {
  it('contains a landscape picture by its width and a portrait one by its height', () => {
    expect(fitScale(LANDSCAPE, VIEW)).toBeCloseTo(920 / 2000);
    expect(fitScale({ width: 1000, height: 2000 }, VIEW)).toBeCloseTo(560 / 2000);
  });

  it('keeps one px of room when the view is narrower than its own insets', () => {
    const tiny: View = { width: 50, height: 600, insetX: 40, insetY: 0 };
    expect(fitScale({ width: 100, height: 100 }, tiny)).toBeCloseTo(0.01);
  });
});

describe('scaleLimits', () => {
  it('ends at 1600 % of device pixels', () => {
    expect(MAX_LEVEL).toBe(16);
    expect(scaleLimits(LANDSCAPE, VIEW, 1).max).toBe(MAX_LEVEL);
    expect(scaleLimits(LANDSCAPE, VIEW, 1.25).max).toBeCloseTo(12.8);
  });

  it('never has a maximum below the fit', () => {
    const huge: View = { width: 100_000, height: 100_000, insetX: 0, insetY: 0 };
    const limits = scaleLimits({ width: 100, height: 100 }, huge, 1);
    expect(limits.min).toBe(1000);
    expect(limits.max).toBe(1000);
  });
});

describe('fitted', () => {
  it('centres the picture at the fit scale', () => {
    const zoom = fitted(LANDSCAPE, VIEW);
    expect(zoom.scale).toBeCloseTo(0.46);
    expect(zoom.x).toBeCloseTo(40);
    expect(zoom.y).toBeCloseTo(70);
  });
});

describe('clampPan', () => {
  const big: Zoom = { scale: 1, x: 0, y: 0 };

  it('leaves no gap at either edge of a picture larger than the view', () => {
    expect(clampPan({ ...big, x: 500, y: 300 }, LANDSCAPE, VIEW)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(clampPan({ ...big, x: -5000, y: -5000 }, LANDSCAPE, VIEW)).toEqual({
      scale: 1,
      x: -1000,
      y: -400,
    });
    expect(clampPan({ ...big, x: -300, y: -100 }, LANDSCAPE, VIEW)).toEqual({
      scale: 1,
      x: -300,
      y: -100,
    });
  });

  it('centres a picture smaller than the view on that axis and fixes it', () => {
    // 1000 wide at scale 1 exceeds the 600 high view only vertically: x is the larger-than-view axis here
    const wide: Size = { width: 400, height: 1000 };
    const zoom = clampPan({ scale: 1, x: 123, y: -100 }, wide, VIEW);
    expect(zoom.x).toBe(300);
    expect(zoom.y).toBe(-100);
  });

  it('works on each axis alone', () => {
    const tall: Size = { width: 3000, height: 200 };
    const zoom = clampPan({ scale: 1, x: 50, y: 0 }, tall, VIEW);
    expect(zoom.x).toBe(0);
    expect(zoom.y).toBe(200);
  });

  it('returns the input for a view or an image without room', () => {
    const zoom: Zoom = { scale: 2, x: 7, y: 9 };
    expect(clampPan(zoom, { width: 0, height: 0 }, VIEW)).toBe(zoom);
    expect(clampPan(zoom, LANDSCAPE, { width: 0, height: 0, insetX: 0, insetY: 0 })).toBe(zoom);
  });
});

describe('zoomTo', () => {
  it('keeps the image point under the cursor in place', () => {
    const start = fitted(LANDSCAPE, VIEW);
    const point = { x: 500, y: 300 };
    const before = imageAt(start, point.x, point.y);
    const next = zoomTo(start, 1, point, scene(LANDSCAPE));
    const after = imageAt(next, point.x, point.y);
    expect(next.scale).toBe(1);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps at the minimum (equal to fitted) and at the maximum', () => {
    const start = fitted(LANDSCAPE, VIEW);
    const out = zoomTo({ scale: 1, x: -300, y: -100 }, 0.01, { x: 10, y: 10 }, scene(LANDSCAPE));
    expect(out.scale).toBeCloseTo(start.scale);
    expect(out.x).toBeCloseTo(start.x);
    expect(out.y).toBeCloseTo(start.y);
    const top = zoomTo(start, 99, { x: 500, y: 300 }, scene(LANDSCAPE));
    expect(top.scale).toBe(16);
    const sharp = zoomTo(start, 99, { x: 500, y: 300 }, scene(LANDSCAPE, VIEW, 1.25));
    expect(sharp.scale).toBeCloseTo(12.8);
  });

  it('never leaves a gap at the picture edges after zooming near a corner', () => {
    const start = fitted(LANDSCAPE, VIEW);
    const next = zoomTo(start, 2, { x: 0, y: 0 }, scene(LANDSCAPE));
    expect(next.x).toBeLessThanOrEqual(0);
    expect(next.x + 2000 * 2).toBeGreaterThanOrEqual(1000);
    expect(next.y).toBeLessThanOrEqual(0);
    expect(next.y + 1000 * 2).toBeGreaterThanOrEqual(600);
  });
});

describe('panBy', () => {
  it('moves a zoomed picture and stops at its edges', () => {
    const zoom: Zoom = { scale: 1, x: -100, y: -100 };
    expect(panBy(zoom, { x: -50, y: -20 }, LANDSCAPE, VIEW)).toMatchObject({ x: -150, y: -120 });
    expect(panBy(zoom, { x: 500, y: 500 }, LANDSCAPE, VIEW)).toMatchObject({ x: 0, y: 0 });
    expect(panBy(zoom, { x: -5000, y: -5000 }, LANDSCAPE, VIEW)).toMatchObject({
      x: -1000,
      y: -400,
    });
  });

  it('does not move a fitted picture', () => {
    const zoom = fitted(LANDSCAPE, VIEW);
    const moved = panBy(zoom, { x: 80, y: -60 }, LANDSCAPE, VIEW);
    expect(moved.x).toBeCloseTo(zoom.x);
    expect(moved.y).toBeCloseTo(zoom.y);
  });
});

describe('wheelDelta', () => {
  const event = (
    init: Partial<Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>>,
  ) => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    shiftKey: false,
    ...init,
  });

  it('reads pixels, lines and pages', () => {
    expect(wheelDelta(event({ deltaY: 100 }), 600)).toEqual({ dx: 0, dy: 100 });
    expect(wheelDelta(event({ deltaY: 3, deltaMode: 1 }), 600)).toEqual({ dx: 0, dy: 3 * LINE_PX });
    expect(wheelDelta(event({ deltaY: 1, deltaMode: 2 }), 600)).toEqual({ dx: 0, dy: 600 });
  });

  it('turns a vertical-only delta sideways with Shift', () => {
    expect(wheelDelta(event({ deltaY: 100, shiftKey: true }), 600)).toEqual({ dx: 100, dy: 0 });
  });

  it('keeps a touchpad delta that already has a sideways part', () => {
    expect(wheelDelta(event({ deltaX: 12, deltaY: 30 }), 600)).toEqual({ dx: 12, dy: 30 });
    expect(wheelDelta(event({ deltaX: 12, deltaY: 30, shiftKey: true }), 600)).toEqual({
      dx: 12,
      dy: 30,
    });
  });
});

describe('wheelFactor', () => {
  it('is 1 for no delta and exp(−dy / 100) for a small pinch', () => {
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(-10)).toBeCloseTo(Math.exp(0.1));
    expect(wheelFactor(10)).toBeCloseTo(Math.exp(-0.1));
  });

  it('is clamped to one 1.25× step either way', () => {
    expect(wheelFactor(-400)).toBe(WHEEL_STEP_MAX);
    expect(wheelFactor(400)).toBe(1 / WHEEL_STEP_MAX);
    expect(wheelFactor(-WHEEL_ZOOM_PX)).toBe(WHEEL_STEP_MAX);
  });
});

describe('canStep', () => {
  const limits = { min: 0.46, max: 16 };

  it('refuses − at the fit and + at the maximum, and nothing in between', () => {
    expect(canStep(0.46, -1, limits)).toBe(false);
    expect(canStep(0.46, 1, limits)).toBe(true);
    expect(canStep(16, 1, limits)).toBe(false);
    expect(canStep(16, -1, limits)).toBe(true);
    expect(canStep(1, 1, limits)).toBe(true);
    expect(canStep(1, -1, limits)).toBe(true);
  });
});

describe('stepScale', () => {
  const limits = { min: 0.46, max: 16 };

  it('multiplies by √2, so two steps are ×2', () => {
    const once = stepScale(2, 1, limits, 1);
    expect(once).toBeCloseTo(2 * KEY_STEP);
    expect(stepScale(once, 1, limits, 1)).toBeCloseTo(4);
    expect(stepScale(4, -1, limits, 1)).toBeCloseTo(4 / KEY_STEP);
  });

  it('lands on 100 % when a step would cross it, from either side', () => {
    expect(stepScale(0.8, 1, limits, 1)).toBe(1);
    expect(stepScale(1.2, -1, limits, 1)).toBe(1);
    // the next press leaves it
    expect(stepScale(1, 1, limits, 1)).toBeCloseTo(KEY_STEP);
    expect(stepScale(1, -1, limits, 1)).toBeCloseTo(1 / KEY_STEP);
  });

  it('clamps at the fit and at the maximum', () => {
    expect(stepScale(0.5, -1, limits, 1)).toBe(0.46);
    expect(stepScale(12, 1, limits, 1)).toBe(16);
    expect(stepScale(0.46, -1, limits, 1)).toBe(0.46);
  });
});

describe('levelPercent, isFit, isActual', () => {
  it('counts device pixels', () => {
    expect(levelPercent(1, 1)).toBe(100);
    expect(levelPercent(0.8, 1.25)).toBe(100);
    expect(levelPercent(0.6, 1.5)).toBe(90);
    expect(levelPercent(1.37, 1)).toBe(137);
  });

  it('knows fit within 0.1%', () => {
    const zoom = fitted(LANDSCAPE, VIEW);
    expect(isFit(zoom, LANDSCAPE, VIEW)).toBe(true);
    expect(isFit({ ...zoom, scale: zoom.scale * 1.0005 }, LANDSCAPE, VIEW)).toBe(true);
    expect(isFit({ ...zoom, scale: zoom.scale * 1.01 }, LANDSCAPE, VIEW)).toBe(false);
  });

  it('knows exactly 100 % within 0.1%', () => {
    expect(isActual({ scale: 1, x: 0, y: 0 }, 1)).toBe(true);
    expect(isActual({ scale: 0.8, x: 0, y: 0 }, 1.25)).toBe(true);
    expect(isActual({ scale: 1.02, x: 0, y: 0 }, 1)).toBe(false);
  });
});

describe('carryOver', () => {
  it('keeps the scale and the relative centre for a neighbour of the same size', () => {
    const zoom: Zoom = { scale: 2, x: -1000, y: -700 };
    const next = carryOver(zoom, LANDSCAPE, scene({ ...LANDSCAPE }));
    expect(next.scale).toBe(2);
    expect(next.x).toBeCloseTo(-1000);
    expect(next.y).toBeCloseTo(-700);
  });

  it('fits a neighbour of another size', () => {
    const zoom: Zoom = { scale: 2, x: -1000, y: -700 };
    const other: Size = { width: 1000, height: 1500 };
    expect(carryOver(zoom, LANDSCAPE, scene(other))).toEqual(fitted(other, VIEW));
  });

  it('keeps fit as fit', () => {
    const zoom = fitted(LANDSCAPE, VIEW);
    expect(carryOver(zoom, LANDSCAPE, scene(LANDSCAPE))).toEqual(zoom);
  });

  it('fits to the neutral zoom for a view without room', () => {
    const none: View = { width: 0, height: 0, insetX: 0, insetY: 0 };
    expect(carryOver({ scale: 2, x: 1, y: 1 }, LANDSCAPE, scene(LANDSCAPE, none))).toEqual({
      scale: 1,
      x: 0,
      y: 0,
    });
  });
});

describe('resized', () => {
  const wider: View = { width: 1400, height: 800, insetX: 40, insetY: 20 };

  it('keeps fit as fit', () => {
    const zoom = resized(fitted(LANDSCAPE, VIEW), VIEW, scene(LANDSCAPE, wider));
    expect(zoom).toEqual(fitted(LANDSCAPE, wider));
  });

  it('keeps the scale and the image point at the centre of a zoomed picture', () => {
    const zoom: Zoom = { scale: 2, x: -1000, y: -700 };
    const before = imageAt(zoom, VIEW.width / 2, VIEW.height / 2);
    const next = resized(zoom, VIEW, scene(LANDSCAPE, wider));
    const after = imageAt(next, wider.width / 2, wider.height / 2);
    expect(next.scale).toBe(2);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('raises the scale to a larger new fit', () => {
    const huge: View = { width: 6000, height: 3200, insetX: 0, insetY: 0 };
    const next = resized({ scale: 1.5, x: -500, y: -300 }, VIEW, scene(LANDSCAPE, huge));
    expect(next.scale).toBe(3);
    expect(next).toEqual(fitted(LANDSCAPE, huge));
  });

  it('fits when the view had no size before', () => {
    const none: View = { width: 0, height: 0, insetX: 0, insetY: 0 };
    expect(resized({ scale: 1, x: 0, y: 0 }, none, scene(LANDSCAPE))).toEqual(
      fitted(LANDSCAPE, VIEW),
    );
  });

  it('returns the input when the new view or the image has no room', () => {
    const zoom: Zoom = { scale: 2, x: -1000, y: -700 };
    const none: View = { width: 0, height: 0, insetX: 0, insetY: 0 };
    expect(resized(zoom, VIEW, scene(LANDSCAPE, none))).toBe(zoom);
    expect(resized(zoom, VIEW, scene({ width: 0, height: 0 }, wider))).toBe(zoom);
  });
});

describe('zoomTo to 100 % and doubleClickScale', () => {
  const small = { width: 512, height: 512 };
  it('goes down to 100 % from the larger fit of a small frame only when the floor says so', () => {
    const start = fitted(small, VIEW);
    const centre = { x: VIEW.width / 2, y: VIEW.height / 2 };
    expect(zoomTo(start, 1, centre, scene(small)).scale).toBeCloseTo(start.scale);
    expect(zoomTo(start, 1, centre, { ...scene(small), floor: 1 }).scale).toBe(1);
  });

  it('goes to 100%, else 200%, else twice the fit', () => {
    expect(doubleClickScale(LANDSCAPE, VIEW, 1)).toBe(1);
    expect(doubleClickScale(small, VIEW, 1)).toBe(2);
    expect(doubleClickScale({ width: 200, height: 200 }, VIEW, 1)).toBeCloseTo(2 * (560 / 200));
  });
});

describe('pinchTo', () => {
  const image: Size = { width: 2000, height: 1000 };
  const start = fitted(image, VIEW);
  const here = scene(image);
  const pair = (ax: number, ay: number, bx: number, by: number) =>
    [
      { x: ax, y: ay },
      { x: bx, y: by },
    ] as const;

  it("scales by the fingers' spread and keeps the image point under their midpoint under it", () => {
    const from = pair(450, 300, 550, 300);
    const to = pair(400, 320, 600, 320);
    const next = pinchTo(start, from, to, here);
    expect(next.scale).toBeCloseTo(start.scale * 2, 9);
    const before = imageAt(start, 500, 300);
    const after = imageAt(next, 500, 320);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('stops at fit when pinching in and at the highest level when pinching out', () => {
    expect(pinchTo(start, pair(400, 300, 600, 300), pair(499, 300, 501, 300), here)).toEqual(start);
    const top = pinchTo(start, pair(499, 300, 501, 300), pair(0, 300, 1000, 300), here);
    expect(top.scale).toBeCloseTo(scaleLimits(image, VIEW, 1).max, 9);
  });

  it('never leaves a gap at the picture edges', () => {
    const next = pinchTo(start, pair(100, 300, 200, 300), pair(100, 300, 400, 300), here);
    expect(next.x).toBeLessThanOrEqual(0);
    expect(next.x + image.width * next.scale).toBeGreaterThanOrEqual(VIEW.width);
  });

  it('leaves the picture as it is for fingers on one spot, or a view without room', () => {
    expect(pinchTo(start, pair(300, 300, 300.5, 300), pair(100, 300, 500, 300), here)).toBe(start);
    const none = scene(image, { width: 0, height: 0, insetX: 0, insetY: 0 });
    expect(pinchTo(start, pair(100, 300, 200, 300), pair(100, 300, 300, 300), none)).toBe(start);
  });
});

describe('settled', () => {
  const image: Size = { width: 2000, height: 1000 };
  const fit = fitScale(image, VIEW);

  it('lands a pinch that ends within 4 % of fit on fit, and leaves the rest where it is', () => {
    const near: Zoom = { scale: fit * 1.03, x: -10, y: 5 };
    expect(settled(near, image, VIEW)).toEqual(fitted(image, VIEW));
    const far: Zoom = { scale: fit * 1.05, x: -10, y: 5 };
    expect(settled(far, image, VIEW)).toBe(far);
  });
});

describe('screenBox', () => {
  it("is the picture's top-left and its size times the scale", () => {
    expect(screenBox({ scale: 2, x: -30, y: 12 }, { width: 400, height: 300 })).toEqual({
      x: -30,
      y: 12,
      width: 800,
      height: 600,
    });
  });
});
