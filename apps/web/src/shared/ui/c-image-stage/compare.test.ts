import { describe, expect, it } from 'vitest';

import {
  borderX,
  containBox,
  gripAt,
  nudgeSplit,
  paneAxis,
  splitFrom,
  splitIn,
} from './compare.ts';
import { screenBox } from './zoom.ts';

const SQUARE = { width: 1024, height: 1024 };
const WIDE = { width: 1920, height: 1080 };
const TALL = { width: 1080, height: 1920 };

describe('the comparison', () => {
  it('lays two panes where the worse-fitting frame is bigger: side by side or stacked', () => {
    expect(paneAxis([SQUARE, SQUARE], { width: 1300, height: 700 }, 24)).toBe('row');
    expect(paneAxis([SQUARE, SQUARE], { width: 390, height: 780 }, 24)).toBe('column');
    expect(paneAxis([WIDE, WIDE], { width: 1000, height: 900 }, 24)).toBe('column');
    expect(paneAxis([TALL, TALL], { width: 800, height: 1000 }, 24)).toBe('row');
    expect(paneAxis([TALL, WIDE], { width: 1000, height: 900 }, 24)).toBe('row');
  });

  it('puts the border against the picture, at fit and zoomed, never past its edges', () => {
    const fitBox = screenBox({ scale: 0.5, x: 100, y: 20 }, SQUARE);
    const zoomedBox = screenBox({ scale: 2, x: -400, y: -100 }, SQUARE);
    expect(splitFrom(fitBox, 100 + 256)).toBe(0.5);
    expect(splitFrom(fitBox, 0)).toBe(0);
    expect(splitFrom(fitBox, 5000)).toBe(1);
    expect(splitFrom(zoomedBox, -400 + 512)).toBe(0.25);
    expect(borderX(fitBox, 0.5)).toBe(356);
    expect(borderX(zoomedBox, 0.25)).toBe(112);
  });

  it('moves the border by 5%, 1 % with Shift, whole percents, stopping at the edges', () => {
    expect(nudgeSplit(0.5, 1, false)).toBe(0.55);
    expect(nudgeSplit(0.5, -1, true)).toBe(0.49);
    expect(nudgeSplit(0.07, -1, false)).toBe(0.02);
    expect(nudgeSplit(0.02, -1, false)).toBe(0);
    expect(nudgeSplit(0.98, 1, false)).toBe(1);
  });
});

describe('containBox', () => {
  it('fits a frame of another shape whole inside the common box, centred', () => {
    const box = { width: 232, height: 288 };
    const wide = containBox({ width: 344, height: 192 }, box);
    expect(wide.width).toBe(232);
    expect(wide.height).toBeCloseTo((192 * 232) / 344);
    expect(wide.x).toBe(0);
    expect(wide.y).toBeCloseTo((288 - wide.height) / 2);
    expect(containBox({ width: 116, height: 288 }, box)).toEqual({
      x: 58,
      y: 0,
      width: 116,
      height: 288,
    });
  });

  it('is the whole box for a frame of the same shape or of no known size', () => {
    const box = { width: 100, height: 50 };
    expect(containBox({ width: 200, height: 100 }, box)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
    });
    expect(containBox(undefined, box)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe('splitIn', () => {
  it('takes the border of the common box into the second frame own box', () => {
    const common = { width: 200, height: 100 };
    const inner = { x: 50, y: 0, width: 100, height: 100 };
    expect(splitIn(inner, 0.5, common)).toBe(0.5);
    expect(splitIn(inner, 0.1, common)).toBe(0);
    expect(splitIn(inner, 0.9, common)).toBe(1);
    expect(splitIn(inner, 0.4, common)).toBeCloseTo(0.3);
  });
});

describe('gripAt', () => {
  it('stands in the middle of what is in view', () => {
    expect(gripAt({ x: 0, y: 0, width: 10, height: 400 }, 600)).toBe(200);
    expect(gripAt({ x: 0, y: -500, width: 10, height: 2000 }, 600)).toBe(800);
    expect(gripAt({ x: 0, y: 200, width: 10, height: 2000 }, 600)).toBe(200);
    expect(gripAt({ x: 0, y: 700, width: 10, height: 100 }, 600)).toBe(50);
  });
});
