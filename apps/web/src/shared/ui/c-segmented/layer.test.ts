import { describe, expect, it } from 'vitest';

import { layerBox, leadingEdge, runsOf, splitRuns } from './layer.ts';

// three items of 40 px with a 2 px gap in a 128 px control with 2 px padding
const ITEMS = [
  { left: 2, width: 40 },
  { left: 44, width: 40 },
  { left: 86, width: 40 },
];

describe('layerBox', () => {
  it('spans from the first item’s left edge to the last item’s right edge', () => {
    expect(layerBox(ITEMS, [0, 0], 128)).toEqual({ left: 2, right: 86 });
    expect(layerBox(ITEMS, [0, 1], 128)).toEqual({ left: 2, right: 44 });
    expect(layerBox(ITEMS, [1, 2], 128)).toEqual({ left: 44, right: 2 });
  });

  it('is null without a run or when an item is not measured', () => {
    expect(layerBox(ITEMS, null, 128)).toBeNull();
    expect(layerBox([ITEMS[0] ?? null, null], [0, 1], 128)).toBeNull();
    expect(layerBox(ITEMS, [0, 5], 128)).toBeNull();
  });
});

describe('leadingEdge', () => {
  it('is the edge that moves while the other stays', () => {
    const wide = { left: 2, right: 44 };
    expect(leadingEdge({ left: 2, right: 86 }, wide)).toBe('right');
    expect(leadingEdge(wide, { left: 44, right: 44 })).toBe('left');
  });

  it('is the side the run travels toward when both edges move', () => {
    expect(leadingEdge({ left: 2, right: 86 }, { left: 86, right: 2 })).toBe('right');
    expect(leadingEdge({ left: 86, right: 2 }, { left: 2, right: 86 })).toBe('left');
  });

  it('is the right edge without a previous box', () => {
    expect(leadingEdge(null, { left: 2, right: 86 })).toBe('right');
  });
});

describe('runsOf', () => {
  it('groups adjacent items into runs, in any order', () => {
    expect(runsOf([0, 1, 2])).toEqual([[0, 2]]);
    expect(runsOf([2, 0])).toEqual([
      [0, 0],
      [2, 2],
    ]);
    expect(runsOf([])).toEqual([]);
  });
});

describe('splitRuns', () => {
  const runs = runsOf([0, 2]);

  it('keeps the layer at the run nearest the item it rests at, and hands the other run to the second layer', () => {
    expect(splitRuns(runs, 0)).toEqual({ main: [0, 0], other: [2, 2] });
    expect(splitRuns(runs, 2)).toEqual({ main: [2, 2], other: [0, 0] });
  });

  it('has one run for the layer and none for a second one when the lit items are adjacent', () => {
    expect(splitRuns(runsOf([0, 1, 2]), 2)).toEqual({ main: [0, 2], other: null });
    expect(splitRuns([], 0)).toEqual({ main: null, other: null });
  });
});
