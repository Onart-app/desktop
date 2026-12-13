import { describe, expect, it } from 'vitest';

import {
  clickSelection,
  EMPTY_SELECTION,
  heirAfterRemoval,
  heirsOf,
  openTarget,
  pruneSelection,
  selectionOf,
} from './selection.ts';

import type { CardId, FrameId } from '@onart/contracts';

const ids = (...n: number[]): FrameId[] => n.map((i) => `frm_000000000${String(i)}` as FrameId);
const [a, b, c, d, e] = ids(1, 2, 3, 4, 5) as [FrameId, FrameId, FrameId, FrameId, FrameId];
const order = [a, b, c, d, e];
const plain = { toggle: false, range: false };

describe('clickSelection', () => {
  it('selects one frame on a plain click and replaces what was selected', () => {
    const first = clickSelection(EMPTY_SELECTION, b, plain, order);
    expect(first).toEqual({ ids: [b], anchor: b });
    expect(clickSelection(first, d, plain, order)).toEqual({ ids: [d], anchor: d });
  });

  it('adds and removes a frame on Ctrl+click and moves the anchor', () => {
    const one = clickSelection(EMPTY_SELECTION, a, plain, order);
    const two = clickSelection(one, c, { toggle: true, range: false }, order);
    expect(two).toEqual({ ids: [a, c], anchor: c });
    expect(clickSelection(two, a, { toggle: true, range: false }, order)).toEqual({
      ids: [c],
      anchor: a,
    });
  });

  it('takes the run between the anchor and the click on Shift+click, in either direction', () => {
    const start = clickSelection(EMPTY_SELECTION, b, plain, order);
    const down = clickSelection(start, d, { toggle: false, range: true }, order);
    expect(down.ids).toEqual([b, c, d]);
    expect(down.anchor).toBe(b);
    // the anchor stays, so the range can be widened or turned around
    expect(clickSelection(down, a, { toggle: false, range: true }, order).ids).toEqual([a, b]);
  });

  it('treats Shift+click without a usable anchor as a plain click', () => {
    expect(clickSelection(EMPTY_SELECTION, c, { toggle: false, range: true }, order)).toEqual({
      ids: [c],
      anchor: c,
    });
    const stale = { ids: [a], anchor: 'frm_0000000009' as FrameId };
    expect(clickSelection(stale, c, { toggle: false, range: true }, order)).toEqual({
      ids: [c],
      anchor: c,
    });
  });
});

describe('clickSelection with Ctrl+Shift', () => {
  const both = { toggle: true, range: true };
  const ctrl = { toggle: true, range: false };
  const shift = { toggle: false, range: true };

  it('adds a second range from the Ctrl-clicked anchor and removes nothing', () => {
    // the user's case: a Shift range, then a Ctrl+click elsewhere, then Ctrl+Shift+click for another range
    const first = clickSelection(clickSelection(EMPTY_SELECTION, a, plain, order), b, shift, order);
    expect(first.ids).toEqual([a, b]);
    const anchored = clickSelection(first, d, ctrl, order);
    expect(anchored).toEqual({ ids: [a, b, d], anchor: d });
    const more = clickSelection(anchored, e, both, order);
    expect(more.ids).toEqual([a, b, d, e]);
    expect(more.anchor).toBe(d);
  });

  it('adds the run in either direction and skips frames already chosen', () => {
    const start = { ids: [c, e], anchor: e };
    expect(clickSelection(start, a, both, order)).toEqual({ ids: [c, e, a, b, d], anchor: e });
    expect(clickSelection({ ids: [b, c], anchor: b }, d, both, order).ids).toEqual([b, c, d]);
  });

  it('keeps the anchor, so the next Ctrl+Shift click widens from the same frame', () => {
    const one = clickSelection({ ids: [a], anchor: a }, b, both, order);
    const two = clickSelection(one, d, both, order);
    expect(two).toEqual({ ids: [a, b, c, d], anchor: a });
  });

  it('does not touch the selection when the run is already inside it', () => {
    const all = { ids: [a, b, c], anchor: a };
    expect(clickSelection(all, c, both, order).ids).toEqual([a, b, c]);
  });

  it('leaves Shift+click without Ctrl replacing the selection', () => {
    const picked = { ids: [a, b, d], anchor: d };
    expect(clickSelection(picked, e, shift, order).ids).toEqual([d, e]);
  });

  it('adds only the clicked frame, and anchors on it, when there is no usable anchor', () => {
    expect(clickSelection(EMPTY_SELECTION, c, both, order)).toEqual({ ids: [c], anchor: c });
    const stale = { ids: [a], anchor: 'frm_0000000009' as FrameId };
    expect(clickSelection(stale, c, both, order)).toEqual({ ids: [a, c], anchor: c });
    expect(clickSelection({ ids: [a, c], anchor: null }, c, both, order)).toEqual({
      ids: [a, c],
      anchor: c,
    });
  });
});

describe('selectionOf and pruneSelection', () => {
  it('selects exactly the frames given, anchored on the first', () => {
    expect(selectionOf(order)).toEqual({ ids: order, anchor: a });
    expect(selectionOf([])).toEqual(EMPTY_SELECTION);
  });

  it('drops frames that are no longer shown and keeps the same object when nothing leaves', () => {
    const picked = { ids: [a, c, e], anchor: c };
    expect(pruneSelection(picked, new Set(order))).toBe(picked);
    expect(pruneSelection(picked, new Set([a, e]))).toEqual({ ids: [a, e], anchor: null });
  });
});

describe('a card whose main changed', () => {
  const card = (n: number) => `crd_000000000${String(n)}` as CardId;
  const before = new Map<FrameId, CardId>([
    [a, card(1)],
    [b, card(2)],
    [c, card(3)],
  ]);

  it('names the frame that took the tile of each card whose frame is gone', () => {
    const after = new Map<FrameId, CardId>([
      [d, card(2)],
      [a, card(1)],
    ]);
    expect(heirsOf(before, after)).toEqual(new Map([[b, d]]));
    // every card left: no heir
    expect(heirsOf(before, new Map())).toEqual(new Map());
  });

  it('puts the new main in the selection and the anchor where the old one stood', () => {
    const picked = { ids: [a, b, c], anchor: b };
    const heirs = new Map([[b, d]]);
    expect(pruneSelection(picked, new Set([a, d, c]), heirs)).toEqual({
      ids: [a, d, c],
      anchor: d,
    });
    // without heirs the old main is simply lost
    expect(pruneSelection(picked, new Set([a, d, c]))).toEqual({ ids: [a, c], anchor: null });
  });

  it('selects the heir once when both the old and the new main were selected', () => {
    const picked = { ids: [b, d], anchor: b };
    expect(pruneSelection(picked, new Set([d]), new Map([[b, d]]))).toEqual({
      ids: [d],
      anchor: d,
    });
  });
});

describe('heirAfterRemoval', () => {
  it('is the frame after the deleted one, which took its place', () => {
    expect(heirAfterRemoval(order, new Set([b]))).toBe(c);
    expect(heirAfterRemoval(order, new Set([a]))).toBe(b);
  });

  it('is the frame before when the deleted ones were the last', () => {
    expect(heirAfterRemoval(order, new Set([e]))).toBe(d);
    expect(heirAfterRemoval(order, new Set([d, e]))).toBe(c);
  });

  it('is the one after a run, and after the first of frames apart', () => {
    expect(heirAfterRemoval(order, new Set([b, c]))).toBe(d);
    expect(heirAfterRemoval(order, new Set([b, d]))).toBe(c);
  });

  it('is none when nothing stays or the deleted frames are not in the list', () => {
    expect(heirAfterRemoval([a], new Set([a]))).toBeUndefined();
    expect(heirAfterRemoval(order, new Set(ids(9)))).toBeUndefined();
    expect(heirAfterRemoval([], new Set([a]))).toBeUndefined();
  });
});

describe('openTarget', () => {
  it('opens the one frame, or the first of a crowd', () => {
    expect(openTarget([b], order)).toEqual({ id: b, card: true });
    expect(openTarget([c, a, b], order)).toEqual({ id: c, card: true });
    expect(openTarget([], order)).toBeUndefined();
  });

  it("compares two selected frames, A the earlier one in the gallery's order whichever was chosen first", () => {
    expect(openTarget([a, c], order)).toEqual({ id: a, against: c });
    expect(openTarget([c, a], order)).toEqual({ id: a, against: c });
  });
});
