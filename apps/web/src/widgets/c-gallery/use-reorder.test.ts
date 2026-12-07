import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';

import { registerDropTarget, startCarry } from '../../shared/lib/index.ts';
import { PLACE_HOLD_DISTANCE, REORDER_HOLD } from './reorder.ts';
import { useReorder } from './use-reorder.ts';

import type { OrderStep } from '../../features/frame-actions/index.ts';
import type { FrameId } from '@onart/contracts';
import type { FrameEntry, GallerySection } from './sections.ts';
import type { TileHit } from './reorder.ts';

const frame = (id: string): FrameEntry =>
  ({ kind: 'frame', key: `all:${id}`, id: id as FrameId }) as unknown as FrameEntry;
const list = (...order: string[]): GallerySection[] => [
  { key: 'all', entries: order.map(frame), notes: [] },
];
const keysOf = (sections: readonly GallerySection[]): string[] =>
  (sections[0]?.entries ?? []).map((entry) => entry.key);

const pointer = (type: string, x: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: x,
    clientY: 50,
    ...init,
  });

const TILE_D: TileHit = { key: 'all:d', left: 100, width: 80 };
const TILE_E: TileHit = { key: 'all:e', left: 105, width: 30 };
const TILE_C: TileHit = { key: 'all:c', left: 20, width: 60 };

/** A gallery's reorder on a carry of `a`, with the tile under the pointer set by the test (`over`). */
function setup() {
  const live = shallowRef(list('a', 'b', 'c', 'd', 'e'));
  const commits: OrderStep[] = [];
  const state: { hit: TileHit | null | undefined; target: Element | null } = {
    hit: undefined,
    target: null,
  };
  const scope = effectScope();
  const reorder = scope.run(() =>
    useReorder({
      live: () => live.value,
      hitAt: () => state.hit,
      commit: (step) => {
        commits.push(step);
        return Promise.resolve(true);
      },
      animate: (change) => {
        change();
      },
    }),
  );
  if (reorder === undefined) {
    throw new Error('no scope');
  }
  const press = document.createElement('div');
  document.body.append(press);
  const event = pointer('pointerdown', 10);
  press.addEventListener(
    'pointerdown',
    () => {
      const started = startCarry(event, ['a' as FrameId], {
        onFail: () => undefined,
        hitTest: () => state.target,
        onMove: reorder.move,
        onEnd: reorder.end,
      });
      expect(started).toBe(true);
      reorder.begin(['a' as FrameId], 'all:a');
    },
    { once: true },
  );
  press.dispatchEvent(event);
  return {
    reorder,
    state,
    live,
    commits,
    over: (hit: TileHit | null | undefined, x = 110) => {
      state.hit = hit;
      window.dispatchEvent(pointer('pointermove', x));
    },
    release: () => window.dispatchEvent(pointer('pointerup', 110)),
    stop: () => {
      scope.stop();
      press.remove();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe('the gallery’s reorder mode', () => {
  it('starts after the pointer has rested over a tile, then follows the pointer from tile to tile at once', () => {
    const one = setup();
    one.over(TILE_D, 110);
    // frozen and dimmed already, the neighbours have not parted
    expect([...one.reorder.carried.value]).toEqual(['a']);
    expect(one.reorder.carrying.value).toBe(true);
    expect(one.reorder.reordering.value).toBe(false);
    // the tile it rests on wears a ring until the hold has passed
    expect(one.reorder.holding.value).toBe('all:d');
    vi.advanceTimersByTime(REORDER_HOLD - 1);
    expect(one.reorder.reordering.value).toBe(false);
    expect(one.reorder.holding.value).toBe('all:d');
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:a',
      'all:b',
      'all:c',
      'all:d',
      'all:e',
    ]);

    vi.advanceTimersByTime(1);
    expect(one.reorder.reordering.value).toBe(true);
    expect(one.reorder.holding.value).toBeNull();
    // the pointer is in the left half of d: the block goes before it
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:c',
      'all:a',
      'all:d',
      'all:e',
    ]);

    // in the mode another tile, and the other half, count at once
    one.over(TILE_D, 170);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:c',
      'all:d',
      'all:a',
      'all:e',
    ]);
    one.over(TILE_C, 30);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:a',
      'all:c',
      'all:d',
      'all:e',
    ]);
    one.release();
    one.stop();
  });

  it('holds the place until the pointer has moved away from where it was taken, and never flips on a carried tile', () => {
    const one = setup();
    one.over(TILE_D, 110);
    vi.advanceTimersByTime(REORDER_HOLD);
    const placedBefore = ['all:b', 'all:c', 'all:a', 'all:d', 'all:e'];
    expect(keysOf(one.reorder.sections.value)).toEqual(placedBefore);

    // the parted tiles put another tile under the pointer a few px on: the place stays
    one.over(TILE_E, 110 + PLACE_HOLD_DISTANCE - 15);
    expect(keysOf(one.reorder.sections.value)).toEqual(placedBefore);
    // the dim block itself under the pointer changes nothing, however far
    one.over({ key: 'all:a', left: 0, width: 400 }, 110 + 3 * PLACE_HOLD_DISTANCE);
    expect(keysOf(one.reorder.sections.value)).toEqual(placedBefore);
    // past the distance the tile under the pointer counts
    one.over(TILE_E, 110 + PLACE_HOLD_DISTANCE);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:c',
      'all:d',
      'all:e',
      'all:a',
    ]);
    one.release();
    one.stop();
  });

  it('starts over again when the pointer changes tile before the second is up', () => {
    const one = setup();
    one.over(TILE_D);
    vi.advanceTimersByTime(REORDER_HOLD - 100);
    one.over(TILE_C, 30);
    vi.advanceTimersByTime(REORDER_HOLD - 100);
    expect(one.reorder.reordering.value).toBe(false);
    vi.advanceTimersByTime(100);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:a',
      'all:c',
      'all:d',
      'all:e',
    ]);
    one.release();
    one.stop();
  });

  it('places the block on release in the mode and holds that order until the studio’s lists change', async () => {
    const one = setup();
    one.over(TILE_D, 110);
    vi.advanceTimersByTime(REORDER_HOLD);
    one.release();
    await nextTick();
    expect(one.commits).toEqual([
      { call: { frameIds: ['a'], before: 'd' }, was: ['a', 'b', 'c', 'd', 'e'] },
    ]);
    expect([...one.reorder.carried.value]).toEqual([]);
    // the dropped order is still on screen
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:c',
      'all:a',
      'all:d',
      'all:e',
    ]);
    await vi.advanceTimersByTimeAsync(10);
    one.live.value = list('b', 'c', 'a', 'd', 'e');
    await nextTick();
    expect(one.reorder.carrying.value).toBe(false);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:b',
      'all:c',
      'all:a',
      'all:d',
      'all:e',
    ]);
    one.stop();
  });

  it('keeps a dropped order on screen through a plain click and through a change that is not the frames’ order', async () => {
    const one = setup();
    one.over(TILE_D, 110);
    vi.advanceTimersByTime(REORDER_HOLD);
    one.release();
    await vi.advanceTimersByTimeAsync(10);
    one.reorder.begin(['b' as FrameId], 'all:b');
    one.reorder.end({ moved: false, dropped: false, onTarget: false });
    // a vote or a pending tile's progress: new sections, the same order
    one.live.value = list('a', 'b', 'c', 'd', 'e');
    await nextTick();
    expect(one.reorder.carrying.value).toBe(true);
    expect(keysOf(one.reorder.sections.value)[2]).toBe('all:a');
    one.stop();
  });

  it('takes a page loaded while the frames are carried at the end of the frozen flow, and shows no frame that arrived on top', async () => {
    const one = setup();
    one.over(TILE_D, 110);
    one.live.value = list('new', 'a', 'b', 'c', 'd', 'e', 'f', 'g');
    await nextTick();
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:a',
      'all:b',
      'all:c',
      'all:d',
      'all:e',
      'all:f',
      'all:g',
    ]);
    one.stop();
  });

  it('places nothing on a release before the hold has passed', () => {
    const one = setup();
    one.over(TILE_D);
    vi.advanceTimersByTime(REORDER_HOLD - 1);
    one.release();
    expect(one.commits).toEqual([]);
    expect(one.reorder.carrying.value).toBe(false);
    one.stop();
  });

  it.each([
    [
      'Esc',
      () =>
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            code: 'Escape',
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        ),
    ],
    [
      'a right click',
      () => window.dispatchEvent(pointer('pointermove', 111, { button: 2, buttons: 3 })),
    ],
  ])('cancels in the mode on %s: nothing is sent and the tiles go back', async (_name, cancel) => {
    const one = setup();
    one.over(TILE_D, 110);
    vi.advanceTimersByTime(REORDER_HOLD);
    expect(one.reorder.reordering.value).toBe(true);
    cancel();
    one.release();
    expect(one.commits).toEqual([]);
    expect(one.reorder.carrying.value).toBe(false);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:a',
      'all:b',
      'all:c',
      'all:d',
      'all:e',
    ]);
    await vi.advanceTimersByTimeAsync(10);
    one.stop();
  });

  it('leaves the mode when the pointer leaves the gallery, and places nothing over a drop target', () => {
    const one = setup();
    one.over(TILE_D);
    vi.advanceTimersByTime(REORDER_HOLD);
    one.over(null);
    expect(one.reorder.reordering.value).toBe(false);
    expect(keysOf(one.reorder.sections.value)).toEqual([
      'all:a',
      'all:b',
      'all:c',
      'all:d',
      'all:e',
    ]);

    one.over(TILE_D);
    vi.advanceTimersByTime(REORDER_HOLD);
    expect(one.reorder.reordering.value).toBe(true);
    // a project row under the pointer: its drop is the carry's, the reorder is off
    const row = document.createElement('div');
    document.body.append(row);
    const dropped = vi.fn();
    const forget = registerDropTarget(row, { accepts: ['frame'], onFrames: dropped });
    one.state.target = row;
    one.over(TILE_D);
    expect(one.reorder.reordering.value).toBe(false);
    one.release();
    expect(dropped).toHaveBeenCalledWith(['a']);
    expect(one.commits).toEqual([]);
    forget();
    row.remove();
    one.stop();
  });
});
