import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { carryView, forgetHanded, handedFrames, startCarry } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

// The hand-over of a carry to the Electron shell's OS drag at the window's edge, beside `pointer-drag.test.ts`.

const A = 'frm_0000000001' as FrameId;
const B = 'frm_0000000002' as FrameId;

const html = document.documentElement;
const drag = (): string | undefined => html.dataset.drag;

/** A pointer event of `type`, a left-button mouse. */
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

const move = (x: number, y: number): void => {
  window.dispatchEvent(pointer('pointermove', x, y));
};

/** Presses on a loose tile at (100, 100) and starts a carry of `ids`; nothing is under the pointer. */
const press = (ids: FrameId[] = [A], onFail: () => void = () => undefined): HTMLElement => {
  const tile = document.createElement('div');
  document.body.append(tile);
  const event = pointer('pointerdown', 100, 100);
  tile.addEventListener(
    'pointerdown',
    () => {
      startCarry(event, ids, { onFail, hitTest: () => null });
    },
    { once: true },
  );
  tile.dispatchEvent(event);
  return tile;
};

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A bridge whose OS drag answers `answer`. */
const shell = (answer: { ok: boolean } = { ok: true }) => ({
  startDrag: vi.fn<(ids: readonly string[]) => Promise<{ ok: boolean }>>(() =>
    Promise.resolve(answer),
  ),
  reveal: () => Promise.resolve({ ok: true }),
  pickFolder: () => Promise.resolve(null),
});

const size = (width: number, height: number): void => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
};

let releaseCapture: ReturnType<typeof vi.fn>;
beforeEach(() => {
  // a spy that outlived its test (a cleanup that threw) hands its calls over to `spyOn`
  vi.restoreAllMocks();
  size(1024, 768);
  const setCapture = vi.spyOn(html, 'setPointerCapture').mockImplementation(() => undefined);
  releaseCapture = vi.spyOn(html, 'releasePointerCapture').mockImplementation(() => undefined);
  vi.spyOn(html, 'hasPointerCapture').mockReturnValue(true);
  setCapture.mockClear();
  releaseCapture.mockClear();
});

afterEach(async () => {
  try {
    window.dispatchEvent(new Event('blur'));
    await tick();
    window.dispatchEvent(pointer('pointerdown', 0, 0));
    forgetHanded();
    Reflect.deleteProperty(window, 'onartShell');
    document.body.replaceChildren();
  } finally {
    vi.restoreAllMocks();
  }
});

describe('the hand-over to the shell', () => {
  it('leaving the window: the ids are handed first, then the capture is released, then startDrag; the badge ends', () => {
    const bridge = shell();
    Reflect.set(window, 'onartShell', bridge);
    const order: string[] = [];
    releaseCapture.mockImplementation(() => {
      order.push(`release:${handedFrames.value.join(',')}`);
      // a browser fires this synchronously: it must find no carry to cancel
      html.dispatchEvent(new Event('lostpointercapture'));
    });
    bridge.startDrag.mockImplementation(() => {
      order.push('startDrag');
      return Promise.resolve({ ok: true });
    });
    const onFail = vi.fn();
    press([A, B], onFail);
    move(150, 100);
    expect(carryView.value).not.toBeNull();

    move(window.innerWidth, 100);

    expect(order).toEqual([`release:${A},${B}`, 'startDrag']);
    expect(bridge.startDrag).toHaveBeenCalledWith([A, B]);
    expect(handedFrames.value).toEqual([A, B]);
    expect(drag()).toBeUndefined();
    expect(carryView.value).toBeNull();
    expect(onFail).not.toHaveBeenCalled();
  });

  it.each([
    ['left', -1, 100],
    ['top', 100, -1],
    ['right', 1024, 100],
    ['bottom', 100, 768],
  ])('the %s edge hands over', (_side, x, y) => {
    const bridge = shell();
    Reflect.set(window, 'onartShell', bridge);
    press();
    move(150, 150);
    move(x, y);
    expect(bridge.startDrag).toHaveBeenCalledOnce();
  });

  it('the last pixel inside the window does not hand over', () => {
    const bridge = shell();
    Reflect.set(window, 'onartShell', bridge);
    press();
    move(1023, 767);
    expect(bridge.startDrag).not.toHaveBeenCalled();
    expect(drag()).toBe('carry');
  });

  it('a refused OS drag forgets the ids and tells the owner', async () => {
    Reflect.set(window, 'onartShell', shell({ ok: false }));
    const onFail = vi.fn();
    press([A], onFail);
    move(150, 100);
    move(-5, 100);
    await until(() => {
      expect(onFail).toHaveBeenCalledOnce();
    });
    expect(handedFrames.value).toEqual([]);
  });

  it('swallows the click that could follow the hand-over', () => {
    Reflect.set(window, 'onartShell', shell());
    let clicks = 0;
    document.addEventListener('click', () => (clicks += 1), { once: true });
    const tile = press();
    move(150, 100);
    move(-5, 100);
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(clicks).toBe(0);
  });

  it('lets a click with no press behind it through after the hand-over, and still swallows the release', async () => {
    Reflect.set(window, 'onartShell', shell());
    let clicks = 0;
    document.addEventListener('click', () => (clicks += 1));
    const tile = press();
    move(150, 100);
    move(-5, 100);
    await tick();
    // Enter or Space on a button, or a script's click(): `detail` 0
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(clicks).toBe(1);
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(clicks).toBe(1);
  });

  it('in a browser the carry goes on outside the window and nothing is handed over', () => {
    press();
    move(150, 100);
    move(-50, 100);
    expect(drag()).toBe('carry');
    expect(carryView.value).toEqual({ count: 1, x: -50, y: 100 });
    expect(handedFrames.value).toEqual([]);
  });
});
