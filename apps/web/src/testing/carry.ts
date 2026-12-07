import { vi } from 'vitest';

import { startCarry } from '../shared/lib/index.ts';

import type { FrameId } from '@onart/contracts';

/** A pointer carry under test: move it over elements and let go. */
export interface TestCarry {
  /** Moves the pointer onto `el` (what the hit test finds from now on; `null` = nothing). */
  over: (el: Element | null) => void;
  /** Moves the pointer out of the window (where the Electron shell takes the carry over as an OS drag). */
  leave: () => void;
  /** Lets the button go where the pointer is. */
  release: () => void;
  /** The pointer is cancelled (the system took it). */
  cancel: () => void;
}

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

/** Moves 20 px from the press point (past the carry's slop) and hands back the driver. */
function drive(hit: { el: Element | null }): TestCarry {
  let x = 120;
  window.dispatchEvent(pointer('pointermove', x, 100));
  return {
    over: (el) => {
      hit.el = el;
      x += 5;
      window.dispatchEvent(pointer('pointermove', x, 100));
    },
    leave: () => {
      x = -5;
      window.dispatchEvent(pointer('pointermove', x, 100));
    },
    release: () => {
      window.dispatchEvent(pointer('pointerup', x, 100));
    },
    cancel: () => {
      window.dispatchEvent(pointer('pointercancel', x, 100));
    },
  };
}

/**
 * Presses the mouse on a gallery `tile` and moves past the slop: the gallery starts the carry itself. happy-dom has
 * no layout, so `document.elementFromPoint` is replaced by what `over` last named (undone by `vi.restoreAllMocks`).
 */
export function carryFromTile(tile: Element): TestCarry {
  const hit: { el: Element | null } = { el: null };
  vi.spyOn(document, 'elementFromPoint').mockImplementation(() => hit.el);
  tile.dispatchEvent(pointer('pointerdown', 100, 100));
  return drive(hit);
}

/**
 * Starts a carry of `ids` straight from `startCarry` (for the drop targets' own tests, with no tile): a press on a
 * loose element, then a move past the slop, the hit test injected; `grabbed` is the frame the press is on among `ids`.
 */
export function carryIds(ids: readonly FrameId[], grabbed?: FrameId): TestCarry {
  const hit: { el: Element | null } = { el: null };
  const origin = document.createElement('div');
  document.body.append(origin);
  const down = pointer('pointerdown', 100, 100);
  startCarry(down, ids, {
    onFail: () => undefined,
    hitTest: () => hit.el,
    ...(grabbed === undefined ? {} : { grabbed }),
  });
  origin.remove();
  return drive(hit);
}
