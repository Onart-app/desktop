import { describe, expect, it, vi } from 'vitest';

import { LONG_PRESS_MS } from './use-long-press.ts';
import { useMenuAsk } from './use-menu-ask.ts';

import type { PressPoint } from './use-long-press.ts';

/** A `contextmenu` event on a 100 × 20 element whose bottom-left is (10, 50). */
function contextMenu(at: { x: number; y: number }): { event: MouseEvent; target: HTMLElement } {
  const target = document.createElement('div');
  target.getBoundingClientRect = () => new DOMRect(10, 30, 100, 20);
  const event = new MouseEvent('contextmenu', {
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
  });
  Object.defineProperty(event, 'currentTarget', { value: target });
  return { event, target };
}

describe('useMenuAsk', () => {
  it('asks at the pointer for a right click, stopping the browser menu, and asks again at once (Esc, then a right click)', () => {
    const asked: [PressPoint, boolean][] = [];
    const ask = useMenuAsk((point, byTouch) => asked.push([point, byTouch]), 8);
    const first = contextMenu({ x: 40, y: 22 });
    ask.onContextMenu(first.event);
    ask.onContextMenu(contextMenu({ x: 41, y: 22 }).event);
    expect(first.event.defaultPrevented).toBe(true);
    expect(asked).toEqual([
      [{ x: 40, y: 22 }, false],
      [{ x: 41, y: 22 }, false],
    ]);
  });

  it('swallows the contextmenu that follows a long press', () => {
    vi.useFakeTimers();
    try {
      const asked: [PressPoint, boolean][] = [];
      const ask = useMenuAsk((point, byTouch) => asked.push([point, byTouch]), 8);
      ask.press.start(
        new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 5, clientY: 6 }),
      );
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      ask.onContextMenu(contextMenu({ x: 5, y: 6 }).event);
      expect(asked).toEqual([[{ x: 5, y: 6 }, true]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hangs the menu from the element when the keyboard asks (the event has no position)', () => {
    const asked: [PressPoint, boolean][] = [];
    const ask = useMenuAsk((point, byTouch) => asked.push([point, byTouch]), 8);
    ask.onContextMenu(contextMenu({ x: 0, y: 0 }).event);
    expect(asked).toEqual([[{ x: 18, y: 50 }, false]]);
  });

  it('asks once for a finger that rests, and the lifted finger is a consumed press', () => {
    vi.useFakeTimers();
    try {
      const asked: [PressPoint, boolean][] = [];
      const ask = useMenuAsk((point, byTouch) => asked.push([point, byTouch]), 8);
      ask.press.start(
        new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 5, clientY: 6 }),
      );
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      expect(asked).toEqual([[{ x: 5, y: 6 }, true]]);
      expect(ask.press.consume()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the contextmenu of a pen as a finger’s, so no row lights', () => {
    const asked: [PressPoint, boolean][] = [];
    const ask = useMenuAsk((point, byTouch) => asked.push([point, byTouch]), 8);
    const { event } = contextMenu({ x: 40, y: 22 });
    Object.defineProperty(event, 'pointerType', { value: 'pen' });
    ask.onContextMenu(event);
    expect(asked).toEqual([[{ x: 40, y: 22 }, true]]);
  });
});
