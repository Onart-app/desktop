import { afterEach, describe, expect, it, vi } from 'vitest';

import { CARRY_SLOP, dragIsLive, trackPress } from './pointer-press.ts';

import type { PressEnd, PressOptions } from './pointer-press.ts';

const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: x,
    clientY: y,
    ...init,
  });

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Starts a press at (100, 100) and records how it moved and ended. */
function start(options: Partial<PressOptions> = {}) {
  const ends: { how: PressEnd; moved: boolean }[] = [];
  const moves: number[] = [];
  const press = trackPress(pointer('pointerdown', 100, 100), {
    ...options,
    onMove: (event) => {
      moves.push(event.clientX);
    },
    onEnd: ({ how, moved }) => {
      ends.push({ how, moved });
    },
  });
  return { press, ends, moves };
}

const move = (x: number, y = 100, init: PointerEventInit = {}): void => {
  window.dispatchEvent(pointer('pointermove', x, y, init));
};
const up = (): void => {
  window.dispatchEvent(pointer('pointerup', 100, 100));
};
const esc = (): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event;
};

/** Counts the clicks that reach the document after the press's own capture-phase guard; `detail` 1 is a real click. */
function clicks(): { count: () => number; stop: () => void } {
  let seen = 0;
  const count = (): void => {
    seen += 1;
  };
  document.addEventListener('click', count);
  return {
    count: () => seen,
    stop: () => {
      document.removeEventListener('click', count);
    },
  };
}
const click = (): void => {
  document.body.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
  );
};

afterEach(async () => {
  // the click a drag eats is waited for by a zero timer: let it lapse before the next test presses
  await tick();
});

describe('trackPress', () => {
  it('leaves a press that travels less than the slop alone: no move, a plain end, the click stays', async () => {
    const seen = clicks();
    const { ends, moves, press } = start();
    move(100 + CARRY_SLOP - 1);
    up();
    click();
    expect(moves).toEqual([]);
    expect(press.moved).toBe(false);
    expect(ends).toEqual([{ how: 'up', moved: false }]);
    expect(seen.count()).toBe(1);
    seen.stop();
    await tick();
  });

  it('becomes a drag past the slop, captures the pointer once and reports every move from the one that crossed', () => {
    const capture = vi.fn();
    const html = document.documentElement;
    html.setPointerCapture = capture;
    const { moves, press } = start();
    move(100 + CARRY_SLOP);
    move(130);
    expect(moves).toEqual([100 + CARRY_SLOP, 130]);
    expect(press.moved).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
    up();
  });

  it('holds the capture on the element given (a separator), reads only x, and eats the click after its release', async () => {
    const edge = document.createElement('div');
    const capture = vi.fn();
    edge.setPointerCapture = capture;
    const seen = clicks();
    const { ends, moves } = start({ axis: 'x', captureEl: edge });
    move(100, 200);
    expect(moves).toEqual([]);
    move(100 + CARRY_SLOP, 200);
    expect(moves).toEqual([100 + CARRY_SLOP]);
    expect(capture).toHaveBeenCalledTimes(1);
    up();
    click();
    expect(ends).toEqual([{ how: 'up', moved: true }]);
    expect(seen.count()).toBe(0);
    seen.stop();
    await tick();
  });

  it('counts only the x axis when asked: a vertical wiggle is still a press', () => {
    const { moves, press } = start({ axis: 'x' });
    move(100, 140);
    expect(press.moved).toBe(false);
    move(100 + CARRY_SLOP, 140);
    expect(moves).toEqual([100 + CARRY_SLOP]);
    up();
  });

  it('ends a drag on the release and eats the click that follows it', async () => {
    const seen = clicks();
    const { ends } = start();
    move(150);
    up();
    click();
    expect(ends).toEqual([{ how: 'up', moved: true }]);
    expect(seen.count()).toBe(0);
    // the next, real click is not eaten
    await tick();
    click();
    expect(seen.count()).toBe(1);
    seen.stop();
  });

  it('lets a click with no press behind it (detail 0) through', async () => {
    const seen = clicks();
    start();
    move(150);
    up();
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(seen.count()).toBe(1);
    seen.stop();
    await tick();
  });

  it('cancels on Esc after the drag began, and keeps the key from anything else', () => {
    const { ends } = start();
    expect(esc().defaultPrevented).toBe(false);
    expect(ends).toEqual([]);
    move(150);
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    const key = esc();
    document.removeEventListener('keydown', seen);
    expect(key.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(ends).toEqual([{ how: 'esc', moved: true }]);
    up();
  });

  it('cancels on a right click during the drag (a second button reports as a move) and eats its menu', async () => {
    const { ends } = start();
    move(150);
    move(151, 100, { button: 2, buttons: 3 });
    expect(ends).toEqual([{ how: 'right', moved: true }]);
    const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    // only that one: the next right click opens its menu
    const next = new Event('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(next);
    expect(next.defaultPrevented).toBe(false);
    up();
    await tick();
  });

  it('stops quietly: no end, no more moves, no eaten click', async () => {
    const seen = clicks();
    const { ends, moves, press } = start();
    move(150);
    press.stop();
    move(180);
    up();
    click();
    expect(moves).toEqual([150]);
    expect(ends).toEqual([]);
    expect(seen.count()).toBe(1);
    seen.stop();
    await tick();
  });

  it('says a drag is live from the slop to its end, so a layer’s Esc handler can stand down', () => {
    const { press } = start();
    expect(dragIsLive()).toBe(false);
    move(150);
    expect(dragIsLive()).toBe(true);
    up();
    expect(dragIsLive()).toBe(false);
    const quiet = start();
    move(150);
    quiet.press.stop();
    expect(dragIsLive()).toBe(false);
    expect(press.moved).toBe(true);
  });

  it('is a drag from the first pixel when immediate: Esc ends it before any move', () => {
    const { ends } = start({ immediate: true });
    expect(dragIsLive()).toBe(true);
    const event = esc();
    expect(event.defaultPrevented).toBe(true);
    expect(ends).toEqual([{ how: 'esc', moved: true }]);
    expect(dragIsLive()).toBe(false);
  });
});
