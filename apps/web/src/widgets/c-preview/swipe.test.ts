import { describe, expect, it } from 'vitest';

import {
  AXIS_LOCK_PX,
  chromeFade,
  classify,
  closesSheet,
  isFlick,
  lockAxis,
  rubberBand,
  sheetShift,
  trackOffset,
  velocityOf,
} from './swipe.ts';

import type { SwipeContext } from './swipe.ts';

const both: SwipeContext = {
  width: 400,
  height: 800,
  sheet: 400,
  hasPrevious: true,
  hasNext: true,
};
const first: SwipeContext = { ...both, hasPrevious: false };
const last: SwipeContext = { ...both, hasNext: false };

describe('lockAxis', () => {
  it('waits for 10 px and then takes the bigger axis', () => {
    expect(lockAxis(AXIS_LOCK_PX - 1, 0)).toBeNull();
    expect(lockAxis(6, 8)).toBeNull();
    expect(lockAxis(10, 0)).toBe('x');
    expect(lockAxis(-3, 12)).toBe('y');
    expect(lockAxis(11, -11)).toBe('x');
  });
});

describe('rubberBand', () => {
  it('starts at 0.55 of the travel, never reaches the extent and keeps the sign', () => {
    expect(rubberBand(10, 400)).toBeCloseTo(5.4, 0);
    expect(rubberBand(-10, 400)).toBeCloseTo(-5.4, 0);
    expect(rubberBand(10_000, 400)).toBeLessThan(400);
    expect(rubberBand(200, 400)).toBeLessThan(200);
    expect(rubberBand(0, 400)).toBe(0);
  });

  it('is monotonic', () => {
    let before = 0;
    for (let travel = 10; travel <= 1000; travel += 10) {
      const shown = rubberBand(travel, 400);
      expect(shown).toBeGreaterThan(before);
      before = shown;
    }
  });

  it('shows nothing on an empty stage', () => {
    expect(rubberBand(50, 0)).toBe(0);
  });
});

describe('velocityOf and isFlick', () => {
  it('reads the last 100 ms', () => {
    const samples = [
      { t: 0, x: 0, y: 0 },
      { t: 400, x: 100, y: 0 },
      { t: 450, x: 120, y: 0 },
      { t: 500, x: 140, y: 0 },
    ];
    expect(velocityOf(samples, 'x')).toBeCloseTo(0.4);
    expect(velocityOf(samples, 'y')).toBe(0);
  });

  it('is 0 with one reading or none', () => {
    expect(velocityOf([], 'x')).toBe(0);
    expect(velocityOf([{ t: 5, x: 1, y: 1 }], 'x')).toBe(0);
  });

  it('is a flick at 0.4 px/ms over 24 px in the direction travelled', () => {
    expect(isFlick(-30, -0.4)).toBe(true);
    expect(isFlick(-30, -0.39)).toBe(false);
    expect(isFlick(-23, -1)).toBe(false);
    expect(isFlick(-30, 1)).toBe(false);
  });
});

describe('classify, sideways', () => {
  it('commits at 25 % of the width: left is the next frame, right the previous', () => {
    expect(classify('x', -100, 0, both)).toBe('next');
    expect(classify('x', 100, 0, both)).toBe('previous');
    expect(classify('x', -99, 0, both)).toBe('back');
    expect(classify('x', 99, 0, both)).toBe('back');
  });

  it('commits a short quick flick, and not a slow short drag', () => {
    expect(classify('x', -30, -0.5, both)).toBe('next');
    expect(classify('x', -30, -0.2, both)).toBe('back');
    expect(classify('x', -20, -2, both)).toBe('back');
  });

  it('springs back where there is no neighbour', () => {
    expect(classify('x', 300, 1, first)).toBe('back');
    expect(classify('x', -300, -1, last)).toBe('back');
    expect(classify('x', -300, -1, first)).toBe('next');
    expect(classify('x', 300, 1, last)).toBe('previous');
  });

  it('a drag back toward the start with the finger still moving the old way springs back', () => {
    expect(classify('x', -10, 0.9, both)).toBe('back');
  });
});

describe('classify, vertical', () => {
  it('closes at 20 % of the height and on a flick', () => {
    expect(classify('y', 160, 0, both)).toBe('close');
    expect(classify('y', 159, 0, both)).toBe('back');
    expect(classify('y', 40, 0.6, both)).toBe('close');
  });

  it('opens the sheet at 25 % of its height and on a flick', () => {
    expect(classify('y', -100, 0, both)).toBe('open');
    expect(classify('y', -99, 0, both)).toBe('back');
    expect(classify('y', -30, -0.5, both)).toBe('open');
  });
});

describe('closesSheet', () => {
  it('closes by a drag down of a quarter of the sheet or by a flick down', () => {
    expect(closesSheet(100, 0, 400)).toBe(true);
    expect(closesSheet(99, 0, 400)).toBe(false);
    expect(closesSheet(30, 0.5, 400)).toBe(true);
    expect(closesSheet(-200, -1, 400)).toBe(false);
  });
});

describe('what the screen shows while dragging', () => {
  it('follows the finger 1:1 sideways where a neighbour exists', () => {
    expect(trackOffset('x', -123, both)).toBe(-123);
    expect(trackOffset('x', 123, both)).toBe(123);
  });

  it('stretches like a rubber band past the ends', () => {
    expect(trackOffset('x', 200, first)).toBe(rubberBand(200, 400));
    expect(trackOffset('x', 200, first)).toBeLessThan(200);
    expect(trackOffset('x', -200, last)).toBe(rubberBand(-200, 400));
    expect(trackOffset('x', -200, first)).toBe(-200);
  });

  it('moves the picture down only, and the sheet up only up to fully open', () => {
    expect(trackOffset('y', 70, both)).toBe(70);
    expect(trackOffset('y', -70, both)).toBe(0);
    expect(sheetShift(-70, both)).toBe(-70);
    expect(sheetShift(-700, both)).toBe(-400);
    expect(sheetShift(70, both)).toBe(0);
  });

  it('fades the chrome out over 40 % of the height', () => {
    expect(chromeFade(0, both)).toBe(0);
    expect(chromeFade(160, both)).toBe(0.5);
    expect(chromeFade(900, both)).toBe(1);
    expect(chromeFade(50, { ...both, height: 0 })).toBe(0);
  });
});
