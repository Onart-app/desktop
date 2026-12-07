import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';

import { usePan } from './use-pan.ts';

/** A pointer event at (`x`, `y`) with `buttons` held. */
const pointer = (type: string, x: number, y: number, buttons: number): PointerEvent =>
  new PointerEvent(type, { clientX: x, clientY: y, buttons });

/** A pan over spies, inside a scope the test stops. */
function open() {
  const env = { started: vi.fn(), by: vi.fn(), ended: vi.fn() };
  const scope = effectScope();
  const pan = scope.run(() => usePan(env));
  if (pan === undefined) {
    throw new Error('no pan');
  }
  return { env, pan, scope };
}

describe('usePan', () => {
  it('ends when the window loses focus mid-drag', () => {
    const { env, pan, scope } = open();
    pan.start(pointer('pointerdown', 10, 10, 1), true);
    expect(pan.dragging.value).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(pan.dragging.value).toBe(false);
    expect(env.ended).toHaveBeenCalledTimes(1);
    window.dispatchEvent(pointer('pointermove', 40, 10, 1));
    expect(env.by).not.toHaveBeenCalled();
    scope.stop();
  });

  it('ends as cancelled on Esc and on a right click, and as released on a button up', () => {
    const { env, pan, scope } = open();
    const ends = [
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' })),
      () => window.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })),
      () => window.dispatchEvent(pointer('pointerup', 40, 10, 0)),
    ];
    for (const end of ends) {
      pan.start(pointer('pointerdown', 10, 10, 1), false);
      window.dispatchEvent(pointer('pointermove', 40, 10, 1));
      expect(pan.dragging.value).toBe(true);
      end();
      expect(pan.dragging.value).toBe(false);
    }
    expect(env.ended.mock.calls).toEqual([[true], [true], [false]]);
    scope.stop();
  });

  it('puts the picture back on Esc pressed before the middle button’s first move', () => {
    const { env, pan, scope } = open();
    pan.start(pointer('pointerdown', 10, 10, 1), true);
    expect(pan.dragging.value).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    expect(pan.dragging.value).toBe(false);
    expect(env.ended.mock.calls).toEqual([[true]]);
    scope.stop();
  });

  it('ends on a move that finds no button held, and does not move the picture', () => {
    const { env, pan, scope } = open();
    pan.start(pointer('pointerdown', 10, 10, 1), true);
    window.dispatchEvent(pointer('pointermove', 30, 10, 0));
    expect(env.by).not.toHaveBeenCalled();
    expect(pan.dragging.value).toBe(false);
    expect(env.ended).toHaveBeenCalledTimes(1);
    scope.stop();
  });
});
