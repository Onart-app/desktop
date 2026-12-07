import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { carryView, forgetHanded, registerDropTarget, startCarry } from './pointer-drag.ts';

import type { CarryOptions } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';

const A = 'frm_0000000001' as FrameId;
const B = 'frm_0000000002' as FrameId;

const html = document.documentElement;
const drag = (): string | undefined => html.dataset.drag;

/** A pointer event of `type`, a left-button mouse unless `init` says otherwise. */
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

/** A tile in the page, a target, and the element under the pointer (the hit test). */
const page = (): {
  tile: HTMLElement;
  zone: HTMLElement;
  inner: HTMLElement;
  hit: { el: Element | null };
} => {
  const tile = document.createElement('div');
  const zone = document.createElement('div');
  const inner = document.createElement('span');
  zone.append(inner);
  document.body.append(tile, zone);
  return { tile, zone, inner, hit: { el: null } };
};

interface Options {
  onFail?: () => void;
}

/** Presses on `tile` at (100, 100) and starts a carry of `ids` with the injected hit test. */
const press = (
  tile: HTMLElement,
  hit: { el: Element | null },
  ids: FrameId[] = [A],
  options: Options = {},
): void => {
  const event = pointer('pointerdown', 100, 100);
  tile.addEventListener(
    'pointerdown',
    () => {
      startCarry(event, ids, {
        onFail: options.onFail ?? (() => undefined),
        hitTest: () => hit.el,
      });
    },
    { once: true },
  );
  tile.dispatchEvent(event);
};

const move = (x: number, y: number): void => {
  window.dispatchEvent(pointer('pointermove', x, y));
};

/** Counts the clicks that reach the document (in the bubble phase, after the carry's own capture-phase guard). */
const clicks = (): { count: () => number } => {
  let seen = 0;
  document.addEventListener('click', () => (seen += 1));
  return { count: () => seen };
};

const tick = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

let setCapture: ReturnType<typeof vi.fn>;
let releaseCapture: ReturnType<typeof vi.fn>;
beforeEach(() => {
  // a spy that outlived its test (a cleanup that threw, a stub another file left on <html>) hands its calls over to `spyOn`
  vi.restoreAllMocks();
  vi.useFakeTimers();
  setCapture = vi.spyOn(html, 'setPointerCapture').mockImplementation(() => undefined);
  releaseCapture = vi.spyOn(html, 'releasePointerCapture').mockImplementation(() => undefined);
  vi.spyOn(html, 'hasPointerCapture').mockReturnValue(true);
  setCapture.mockClear();
  releaseCapture.mockClear();
});

afterEach(async () => {
  try {
    // the module's own ends: a blur cancels any press still on, the next press forgets the handed ids and the swallows
    window.dispatchEvent(new Event('blur'));
    await tick();
    window.dispatchEvent(pointer('pointerdown', 0, 0));
    forgetHanded();
    Reflect.deleteProperty(window, 'onartShell');
    document.body.replaceChildren();
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

describe('a pointer carry', () => {
  it('does nothing under 4 px and leaves the click to the tile', async () => {
    const { tile, hit } = page();
    const seen = clicks();
    press(tile, hit);
    move(102, 102);
    expect(drag()).toBeUndefined();
    expect(setCapture).not.toHaveBeenCalled();
    window.dispatchEvent(pointer('pointerup', 102, 102));
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await tick();
    expect(seen.count()).toBe(1);
  });

  it('past 4 px captures the pointer on <html> and carries: the closed hand and the badge feed', () => {
    const { tile, hit } = page();
    press(tile, hit, [A, B]);
    move(110, 100);
    expect(setCapture).toHaveBeenCalledWith(1);
    expect(drag()).toBe('carry');
    expect(carryView.value).toEqual({ count: 2, x: 110, y: 100 });
    move(120, 130);
    expect(carryView.value).toEqual({ count: 2, x: 120, y: 130 });
  });

  it('over a target that takes frames the hand is open, off it closed again', () => {
    const { tile, zone, inner, hit } = page();
    const onOver = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames: vi.fn(), onOver });
    expect(zone.hasAttribute('data-drop-target')).toBe(true);
    press(tile, hit);
    hit.el = inner;
    move(200, 100);
    expect(drag()).toBe('over');
    expect(onOver).toHaveBeenLastCalledWith(true);
    hit.el = tile;
    move(210, 100);
    expect(drag()).toBe('carry');
    expect(onOver).toHaveBeenLastCalledWith(false);
    expect(onOver).toHaveBeenCalledTimes(2);
  });

  it('releases onto a target: onFrames once, the carry over, the next click swallowed and only that one', () => {
    const { tile, zone, hit } = page();
    const onFrames = vi.fn();
    const onOver = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames, onOver });
    const seen = clicks();
    press(tile, hit, [A, B]);
    hit.el = zone;
    move(200, 100);
    window.dispatchEvent(pointer('pointerup', 200, 100));
    expect(onFrames).toHaveBeenCalledExactlyOnceWith([A, B]);
    expect(onOver).toHaveBeenLastCalledWith(false);
    expect(drag()).toBeUndefined();
    expect(carryView.value).toBeNull();
    expect(releaseCapture).toHaveBeenCalledWith(1);

    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(seen.count()).toBe(0);
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(seen.count()).toBe(1);
  });

  it('drops nothing off a target but still swallows the click', () => {
    const { tile, zone, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    const seen = clicks();
    press(tile, hit);
    hit.el = tile;
    move(150, 100);
    window.dispatchEvent(pointer('pointerup', 150, 100));
    expect(onFrames).not.toHaveBeenCalled();
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(seen.count()).toBe(0);
  });

  it('keeps the carry when the pressed tile is removed mid-carry (virtual rows remount)', () => {
    const { tile, zone, inner, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    press(tile, hit);
    move(120, 100);
    tile.remove();
    hit.el = inner;
    move(200, 100);
    expect(drag()).toBe('over');
    window.dispatchEvent(pointer('pointerup', 200, 100));
    expect(onFrames).toHaveBeenCalledOnce();
  });

  it('Esc ends the carry without a drop, is kept from the gallery (the selection stays) and the release click is swallowed', () => {
    const { tile, zone, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    const galleryEsc = vi.fn();
    window.addEventListener('keydown', galleryEsc);
    const seen = clicks();
    press(tile, hit);
    hit.el = zone;
    move(200, 100);

    const esc = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(galleryEsc).not.toHaveBeenCalled();
    expect(drag()).toBeUndefined();
    expect(carryView.value).toBeNull();

    // the button is still down: its release comes later and must not drop or click
    move(210, 100);
    window.dispatchEvent(pointer('pointerup', 210, 100));
    expect(onFrames).not.toHaveBeenCalled();
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(seen.count()).toBe(0);
    window.removeEventListener('keydown', galleryEsc);
  });

  it('leaves Esc alone before the pointer has moved 4 px', () => {
    const { tile, hit } = page();
    const galleryEsc = vi.fn();
    window.addEventListener('keydown', galleryEsc);
    press(tile, hit);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    expect(galleryEsc).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', galleryEsc);
  });

  it.each([
    ['pointercancel', () => window.dispatchEvent(pointer('pointercancel', 0, 0))],
    ['a window blur', () => window.dispatchEvent(new Event('blur'))],
    ['a lost capture', () => html.dispatchEvent(new Event('lostpointercapture'))],
  ])('%s clears the carry, drops nothing and swallows the click', (_name, end) => {
    const { tile, zone, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    const seen = clicks();
    press(tile, hit);
    hit.el = zone;
    move(200, 100);
    expect(drag()).toBe('over');
    end();
    expect(drag()).toBeUndefined();
    expect(carryView.value).toBeNull();
    expect(onFrames).not.toHaveBeenCalled();
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(seen.count()).toBe(0);
  });

  it('is not started by a finger, a pen, another button or an empty selection', () => {
    const { tile, hit } = page();
    const start = (init: PointerEventInit, ids: FrameId[] = [A]): void => {
      const event = pointer('pointerdown', 100, 100, init);
      tile.addEventListener(
        'pointerdown',
        () => {
          startCarry(event, ids, { onFail: vi.fn(), hitTest: () => hit.el });
        },
        { once: true },
      );
      tile.dispatchEvent(event);
      move(150, 150);
      expect(drag()).toBeUndefined();
    };
    start({ pointerType: 'touch' });
    start({ pointerType: 'pen' });
    start({ button: 2 });
    start({}, []);
  });

  it('is not started by a press on a button or on [data-no-carry]', () => {
    const { tile, hit } = page();
    const button = document.createElement('button');
    const marked = document.createElement('div');
    marked.setAttribute('data-no-carry', '');
    const inside = document.createElement('i');
    marked.append(inside);
    tile.append(button, marked);
    for (const origin of [button, inside]) {
      const event = pointer('pointerdown', 100, 100);
      origin.addEventListener(
        'pointerdown',
        () => {
          startCarry(event, [A], { onFail: vi.fn(), hitTest: () => hit.el });
        },
        { once: true },
      );
      origin.dispatchEvent(event);
      move(150, 150);
      expect(drag()).toBeUndefined();
    }
  });

  it('stops serving a target once it is unregistered', () => {
    const { tile, zone, hit } = page();
    const stop = registerDropTarget(zone, { accepts: ['frame'], onFrames: vi.fn() });
    stop();
    expect(zone.hasAttribute('data-drop-target')).toBe(false);
    press(tile, hit);
    hit.el = zone;
    move(200, 100);
    expect(drag()).toBe('carry');
  });
});

describe('a pointer carry — the owner’s hooks and the right-click cancel', () => {
  /** Presses on `tile` and starts a carry whose hooks are the given spies. */
  const hooked = (tile: HTMLElement, hit: { el: Element | null }, options: CarryOptions) => {
    const event = pointer('pointerdown', 100, 100);
    tile.addEventListener(
      'pointerdown',
      () => {
        expect(startCarry(event, [A], { hitTest: () => hit.el, ...options })).toBe(true);
      },
      { once: true },
    );
    tile.dispatchEvent(event);
  };

  it('tells the owner every move past the slop, with whether a target is under the pointer, and how it ended', () => {
    const { tile, zone, inner, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    const onMove = vi.fn();
    const onEnd = vi.fn();
    hooked(tile, hit, { onFail: () => undefined, onMove, onEnd });
    move(101, 100);
    expect(onMove).not.toHaveBeenCalled();
    move(110, 100);
    hit.el = inner;
    move(200, 100);
    expect(onMove.mock.calls).toEqual([
      [{ x: 110, y: 100 }, false],
      [{ x: 200, y: 100 }, true],
    ]);
    window.dispatchEvent(pointer('pointerup', 200, 100));
    expect(onEnd).toHaveBeenCalledWith({ moved: true, dropped: true, onTarget: true });
    expect(onFrames).toHaveBeenCalledOnce();
  });

  it('tells the owner a release over nothing is a drop that no target takes, and a press that never moved is not a drop', () => {
    const { tile, hit } = page();
    const onEnd = vi.fn();
    hooked(tile, hit, { onFail: () => undefined, onEnd });
    move(150, 100);
    window.dispatchEvent(pointer('pointerup', 150, 100));
    expect(onEnd).toHaveBeenLastCalledWith({ moved: true, dropped: true, onTarget: false });

    const again = page();
    hooked(again.tile, again.hit, { onFail: () => undefined, onEnd });
    window.dispatchEvent(pointer('pointerup', 100, 100));
    expect(onEnd).toHaveBeenLastCalledWith({ moved: false, dropped: false, onTarget: false });
  });

  it('a right click during the carry ends it with no drop, and its menu stays shut', async () => {
    const { tile, zone, hit } = page();
    const onFrames = vi.fn();
    registerDropTarget(zone, { accepts: ['frame'], onFrames });
    const onEnd = vi.fn();
    hooked(tile, hit, { onFail: () => undefined, onEnd });
    hit.el = zone;
    move(200, 100);
    // a second button pressed while the first is held reports as a move
    move(201, 100);
    window.dispatchEvent(pointer('pointermove', 201, 100, { button: 2, buttons: 3 }));
    expect(onEnd).toHaveBeenCalledWith({ moved: true, dropped: false, onTarget: false });
    expect(drag()).toBeUndefined();
    const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    window.dispatchEvent(pointer('pointerup', 201, 100));
    expect(onFrames).not.toHaveBeenCalled();
    await tick();
  });
});
