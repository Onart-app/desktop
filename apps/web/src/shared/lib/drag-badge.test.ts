import { afterEach, describe, expect, it } from 'vitest';

import { useDragBadge } from './drag-badge.ts';
import { startCarry } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';

const A = 'frm_0000000001' as FrameId;
const B = 'frm_0000000002' as FrameId;

const pointer = (type: string, x: number, y: number): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: x,
    clientY: y,
  });

/** Presses at (100, 100) with a carry of `ids`. */
const press = (ids: FrameId[]): void => {
  startCarry(pointer('pointerdown', 100, 100), ids, {
    onFail: () => undefined,
    hitTest: () => null,
  });
};

const SHELL = {
  startDrag: () => Promise.resolve({ ok: true }),
  reveal: () => Promise.resolve({ ok: true }),
  pickFolder: () => Promise.resolve(null),
};

afterEach(() => {
  window.dispatchEvent(pointer('pointercancel', 0, 0));
  Reflect.deleteProperty(window, 'onartShell');
});

describe('the drag badge', () => {
  it('shows at the pointer once the pointer carries frames, and follows it', () => {
    const badge = useDragBadge();
    expect(badge.shown.value).toBe(false);
    press([A]);
    expect(badge.shown.value).toBe(false);

    window.dispatchEvent(pointer('pointermove', 120, 80));
    expect(badge.shown.value).toBe(true);
    expect(badge.at.value).toEqual({ x: 120, y: 80 });
    expect(badge.count.value).toBe(1);

    window.dispatchEvent(pointer('pointermove', 130, 95));
    expect(badge.at.value).toEqual({ x: 130, y: 95 });
  });

  it('carries the count of several frames', () => {
    const badge = useDragBadge();
    press([A, B]);
    window.dispatchEvent(pointer('pointermove', 150, 150));
    expect(badge.count.value).toBe(2);
  });

  it.each(['pointerup', 'pointercancel'])('hides on %s and stays hidden', (type) => {
    const badge = useDragBadge();
    press([A]);
    window.dispatchEvent(pointer('pointermove', 150, 150));
    window.dispatchEvent(pointer(type, 150, 150));
    expect(badge.shown.value).toBe(false);
    expect(badge.count.value).toBe(0);
    window.dispatchEvent(pointer('pointermove', 160, 160));
    expect(badge.shown.value).toBe(false);
  });

  it('hides on Esc and on a window blur', () => {
    const badge = useDragBadge();
    press([A]);
    window.dispatchEvent(pointer('pointermove', 150, 150));
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    expect(badge.shown.value).toBe(false);

    press([A]);
    window.dispatchEvent(pointer('pointermove', 150, 150));
    window.dispatchEvent(new Event('blur'));
    expect(badge.shown.value).toBe(false);
  });

  it('shows in the Electron shell too, and ends when the shell takes the drag over', () => {
    Reflect.set(window, 'onartShell', SHELL);
    const badge = useDragBadge();
    press([A]);
    window.dispatchEvent(pointer('pointermove', 150, 150));
    expect(badge.shown.value).toBe(true);
    window.dispatchEvent(pointer('pointermove', -5, 150));
    expect(badge.shown.value).toBe(false);
  });
});
