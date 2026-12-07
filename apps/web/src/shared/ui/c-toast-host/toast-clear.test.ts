import { describe, expect, it } from 'vitest';

import { toastShift } from './toast-clear.ts';

const VIEW = { width: 400, height: 800 };
const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe('toastShift', () => {
  const toast = box(100, 700, 300, 750);

  it('leaves the toasts where they stand when nothing is under them', () => {
    expect(toastShift(toast, [box(0, 100, 400, 600)], VIEW, 8)).toEqual({ dx: 0, dy: 0 });
  });

  it('stands above a foot that reaches the toasts, a gap over its top', () => {
    expect(toastShift(toast, [box(0, 720, 400, 800)], VIEW, 8)).toEqual({ dx: 0, dy: -38 });
  });

  it('stands beside a popover that runs down to the window’s foot, on the nearer side', () => {
    const wide = { width: 1000, height: 800 };
    const popover = box(450, 40, 650, 780);
    // left needs 158, right 258
    expect(toastShift(box(400, 700, 600, 750), [popover], wide, 8)).toEqual({ dx: -158, dy: 0 });
    // the left side has no room left in the window: it goes to the right
    expect(toastShift(box(100, 700, 300, 750), [box(120, 40, 320, 780)], wide, 8)).toEqual({
      dx: 228,
      dy: 0,
    });
  });

  it('stays put when there is no way round', () => {
    expect(toastShift(toast, [box(0, 20, 400, 800)], VIEW, 8)).toEqual({ dx: 0, dy: 0 });
  });
});
