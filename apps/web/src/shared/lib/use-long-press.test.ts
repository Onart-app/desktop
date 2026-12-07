import { effectScope } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createReleaseGuard,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  RELEASE_GRACE_MS,
  useLongPress,
} from './use-long-press.ts';

import type { LongPress, PressPoint } from './use-long-press.ts';

const pointer = (x: number, y: number, pointerType = 'touch'): PointerEvent =>
  ({ clientX: x, clientY: y, pointerType }) as PointerEvent;

let pressed: PressPoint[];
let press: LongPress;
let scope: ReturnType<typeof effectScope>;

beforeEach(() => {
  vi.useFakeTimers();
  pressed = [];
  scope = effectScope();
  const made = scope.run(() =>
    useLongPress((point) => {
      pressed.push(point);
    }),
  );
  if (made === undefined) {
    throw new Error('the scope did not run');
  }
  press = made;
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

describe('useLongPress', () => {
  it('fires at the point of the finger after 450 ms', () => {
    press.start(pointer(30, 40));
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(pressed).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(pressed).toEqual([{ x: 30, y: 40 }]);
  });

  it('is cancelled by a drift of more than 8 px, and survives one of exactly 8', () => {
    press.start(pointer(0, 0));
    press.move(pointer(LONG_PRESS_SLOP, 0));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveLength(1);

    press.start(pointer(0, 0));
    press.move(pointer(LONG_PRESS_SLOP + 1, 0));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveLength(1);
  });

  it('fires once per press, however long the finger rests', () => {
    press.start(pointer(0, 0));
    vi.advanceTimersByTime(LONG_PRESS_MS * 5);
    expect(pressed).toHaveLength(1);
  });

  it('is cancelled by lifting the finger', () => {
    press.start(pointer(0, 0));
    press.end();
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(pressed).toEqual([]);
  });

  it('never fires for a mouse, and fires for a pen', () => {
    press.start(pointer(0, 0, 'mouse'));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toEqual([]);
    press.start(pointer(0, 0, 'pen'));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveLength(1);
  });

  it('tells the click after a press that it is the press, once', () => {
    press.start(pointer(0, 0));
    expect(press.consume()).toBe(false);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    press.end();
    expect(press.consume()).toBe(true);
    expect(press.consume()).toBe(false);
  });

  it('forgets an unconsumed press when the next pointer goes down', () => {
    press.start(pointer(0, 0));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    press.start(pointer(0, 0, 'mouse'));
    expect(press.consume()).toBe(false);
  });

  it('stops waiting when its scope is disposed', () => {
    press.start(pointer(0, 0));
    scope.stop();
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(pressed).toEqual([]);
  });
});

describe('createReleaseGuard', () => {
  it('takes the first click after an armed press, once', () => {
    const guard = createReleaseGuard();
    guard.arm();
    guard.release(1000);
    expect(guard.take(1010)).toBe(true);
    expect(guard.take(1020)).toBe(false);
  });

  it('lets every click through when nothing is armed', () => {
    expect(createReleaseGuard().take(5)).toBe(false);
  });

  it('forgets the press after the grace, so a later tap is never lost', () => {
    const guard = createReleaseGuard();
    guard.arm();
    guard.release(1000);
    expect(guard.take(1000 + RELEASE_GRACE_MS + 1)).toBe(false);
    guard.arm();
    guard.release(2000);
    expect(guard.take(2000 + RELEASE_GRACE_MS)).toBe(true);
  });

  it('forgets the press when a new one begins, and still holds while the finger is down', () => {
    const guard = createReleaseGuard();
    guard.arm();
    expect(guard.take(10_000)).toBe(true);
    guard.arm();
    guard.press();
    guard.release(1);
    expect(guard.take(2)).toBe(false);
  });
});
