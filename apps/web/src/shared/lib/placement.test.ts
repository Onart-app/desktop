import { describe, expect, it } from 'vitest';

import { clamp } from './math.ts';
import { MENU_EDGE, placeBelow, placeTooltip } from './placement.ts';

const VIEWPORT = { width: 1000, height: 800 };
const anchor = (top: number, left = 100) => ({ left, top, right: left + 200, bottom: top + 40 });

describe('clamp', () => {
  it('keeps a value inside the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe('placeBelow', () => {
  it('opens below the anchor when the layer fits there', () => {
    const spot = placeBelow(anchor(100), { width: 240, height: 200 }, VIEWPORT);
    expect(spot).toMatchObject({ left: 100, top: 144, flipped: false });
  });

  it('flips above the anchor when there is no room below', () => {
    const spot = placeBelow(anchor(700), { width: 240, height: 200 }, VIEWPORT);
    expect(spot.flipped).toBe(true);
    expect(spot.top).toBe(700 - 4 - 200);
  });

  it('slides a layer that hangs from a point up to the window’s edge instead of scrolling it', () => {
    const point = { left: 100, top: 300, right: 100, bottom: 300 };
    const spot = placeBelow(point, { width: 240, height: 700 }, VIEWPORT);
    expect(spot).toMatchObject({ top: 800 - 8 - 700, maxHeight: 700, flipped: false });
  });

  it('keeps a menu’s edge distance and scrolls what the window cannot hold', () => {
    const point = { left: 100, top: 300, right: 100, bottom: 300 };
    const spot = placeBelow(point, { width: 240, height: 790 }, VIEWPORT, { margin: MENU_EDGE });
    expect(spot).toMatchObject({ top: MENU_EDGE, maxHeight: 800 - 2 * MENU_EDGE });
    expect(
      placeBelow(point, { width: 240, height: 700 }, VIEWPORT, { margin: MENU_EDGE }).top,
    ).toBe(800 - MENU_EDGE - 700);
  });

  it('keeps a bar clear at the top: a tall menu from a point stops under it', () => {
    const point = { left: 100, top: 300, right: 100, bottom: 300 };
    const spot = placeBelow(point, { width: 240, height: 790 }, VIEWPORT, {
      margin: MENU_EDGE,
      top: 48,
    });
    expect(spot).toMatchObject({ top: 48, maxHeight: 800 - MENU_EDGE - 48 });
  });

  it('takes the larger side of an anchor it must not cover and reports a max height when neither side fits', () => {
    const spot = placeBelow(anchor(300), { width: 240, height: 700 }, VIEWPORT);
    expect(spot).toMatchObject({ top: 344, flipped: false });
    expect(spot.maxHeight).toBeLessThan(700);
  });

  it('keeps the layer inside the viewport horizontally and can align to the end', () => {
    expect(placeBelow(anchor(100, 900), { width: 240, height: 100 }, VIEWPORT).left).toBe(752);
    expect(
      placeBelow(anchor(100), { width: 100, height: 100 }, VIEWPORT, { align: 'end' }).left,
    ).toBe(200);
  });
});

describe('placeTooltip', () => {
  it('centres under the anchor', () => {
    const spot = placeTooltip(anchor(100, 400), { width: 100, height: 28 }, VIEWPORT);
    expect(spot.left).toBe(450);
    expect(spot.top).toBe(146);
  });

  it('stays below an anchor at the right edge, clamped into the viewport', () => {
    const spot = placeTooltip(anchor(100, 900), { width: 100, height: 28 }, VIEWPORT);
    expect(spot.left).toBe(VIEWPORT.width - 100 - 8);
    expect(spot.top).toBe(146);
  });

  it('opens over the anchor when asked, and under it when the room above is too small', () => {
    const over = placeTooltip(anchor(100, 400), { width: 100, height: 28 }, VIEWPORT, true);
    expect(over.top).toBe(100 - 6 - 28);
    expect(over.left).toBe(450);
    expect(placeTooltip(anchor(20, 400), { width: 100, height: 28 }, VIEWPORT, true).top).toBe(66);
  });
});
