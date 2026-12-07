import { describe, expect, it } from 'vitest';

import { OPTIONS, entries, rowsOf, section } from './layout-fixtures.ts';

import {
  blockRange,
  layoutFlow,
  neighbour,
  nextRowHeight,
  rowBreaks,
  scrollToReveal,
  tileAt,
} from './layout.ts';

import type { LayoutSection } from './layout.ts';

describe('layoutFlow', () => {
  it('keeps a short last row at the size of the full rows, left-aligned and never stretched', () => {
    const flow = layoutFlow([section('a', entries(7, 1))], OPTIONS);
    const rows = rowsOf(flow.blocks);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.height).toBe(192);
    expect(rows[1]?.tiles.map((t) => t.width)).toEqual(
      rows[0]?.tiles.slice(0, 2).map((t) => t.width),
    );
    expect(rows[1]?.tiles[0]?.left).toBe(0);
    expect(rows[1]?.tiles[1]?.left).toBe(202);
  });

  it('gives every tile its own proportions at the size of its shape', () => {
    const wide = { key: 'w', aspect: 2, item: 0 };
    const tall = { key: 't', aspect: 0.5, item: 1 };
    const flow = layoutFlow([section('a', [wide, tall])], OPTIONS);
    const [row] = rowsOf(flow.blocks);
    // the two shapes are not one row: the lone wide tile takes the tall one at its own height
    const widths = row?.tiles.map((tile) => tile.width) ?? [];
    expect(row?.tiles.map((t) => t.key)).toEqual(['w', 't']);
    expect(widths[0]).toBeGreaterThan((widths[1] ?? 0) * 3);
  });

  it('never leaves a gap or an overlap between neighbours', () => {
    const odd = Array.from({ length: 23 }, (_, i) => ({
      key: `o${String(i)}`,
      aspect: 0.6 + (i % 7) * 0.23,
      item: i,
    }));
    for (const row of rowsOf(layoutFlow([section('a', odd)], OPTIONS).blocks)) {
      row.tiles.slice(1).forEach((tile, i) => {
        const before = row.tiles[i];
        expect(tile.left).toBeGreaterThanOrEqual((before?.left ?? 0) + (before?.width ?? 0));
        expect(tile.left - ((before?.left ?? 0) + (before?.width ?? 0))).toBeLessThanOrEqual(11);
      });
    }
  });

  it('puts a head above its rows and a gap between sections', () => {
    const flow = layoutFlow(
      [section('a', entries(2, 1), 60), section('b', entries(2, 1, 2), 60)],
      OPTIONS,
    );
    expect(flow.blocks.map((block) => block.kind)).toEqual(['head', 'row', 'head', 'row']);
    expect(flow.blocks[0]).toMatchObject({ top: 0, height: 60, item: 'head-a' });
    expect(flow.blocks[1]).toMatchObject({ top: 60, height: 192 });
    // row 192 + section gap 30 after the row's own trailing gap is taken back
    expect(flow.blocks[2]).toMatchObject({ top: 60 + 192 + 30 });
    expect(flow.height).toBe(60 + 192 + 30 + 60 + 192);
  });

  it('lays a single very wide tile out at the width', () => {
    const flow = layoutFlow([section('a', [{ key: 'p', aspect: 8, item: 0 }])], OPTIONS);
    const [row] = rowsOf(flow.blocks);
    expect(row?.tiles[0]?.width).toBe(1000);
    expect(row?.height).toBe(125);
  });

  it('is empty without a width or without entries, and skips empty sections', () => {
    expect(layoutFlow([section('a', entries(3, 1))], { ...OPTIONS, width: 0 })).toEqual({
      blocks: [],
      height: 0,
    });
    expect(layoutFlow([section('a', [], 40)], OPTIONS).blocks).toEqual([]);
    expect(layoutFlow([], OPTIONS).height).toBe(0);
  });

  it('treats an unusable aspect as a square', () => {
    const flow = layoutFlow(
      [
        section('a', [
          { key: 'x', aspect: Number.NaN, item: 0 },
          { key: 'y', aspect: 0, item: 1 },
        ]),
      ],
      OPTIONS,
    );
    expect(rowsOf(flow.blocks)[0]?.tiles.map((t) => t.width)).toEqual([192, 192]);
  });
});

describe('blockRange', () => {
  const flow = layoutFlow([section('a', entries(40, 1))], OPTIONS);

  it('finds the blocks that touch the band', () => {
    const { first, last } = blockRange(flow, 0, 100);
    expect(first).toBe(0);
    expect(last).toBe(0);
    const middle = blockRange(flow, 500, 700);
    expect(middle.first).toBeGreaterThan(0);
    for (let i = middle.first; i <= middle.last; i += 1) {
      const block = flow.blocks[i];
      expect((block?.top ?? 0) < 700 && (block?.top ?? 0) + (block?.height ?? 0) > 500).toBe(true);
    }
  });

  it('is empty past the end and before the start', () => {
    const past = blockRange(flow, flow.height + 10, flow.height + 500);
    expect(past.first).toBeGreaterThan(past.last);
    expect(blockRange(flow, -500, -10).last).toBe(-1);
  });
});

describe('neighbour', () => {
  const flow = layoutFlow(
    [section('a', entries(5, 1), 60), section('b', entries(5, 1, 5), 60)],
    OPTIONS,
  );

  it('walks left and right across rows and sections in reading order', () => {
    expect(neighbour(flow, 'k0', 'right')?.place.key).toBe('k1');
    expect(neighbour(flow, 'k4', 'right')?.place.key).toBe('k5');
    expect(neighbour(flow, 'k5', 'left')?.place.key).toBe('k4');
    expect(neighbour(flow, 'k0', 'left')).toBeUndefined();
    expect(neighbour(flow, 'k9', 'right')).toBeUndefined();
  });

  it('goes up and down to the tile nearest in the middle', () => {
    expect(neighbour(flow, 'k2', 'down')?.place.key).toBe('k7');
    expect(neighbour(flow, 'k7', 'up')?.place.key).toBe('k2');
    expect(neighbour(flow, 'k2', 'up')).toBeUndefined();
    expect(neighbour(flow, 'missing', 'down')).toBeUndefined();
  });
});

describe('scrollToReveal', () => {
  const band = { viewHeight: 500, margin: 10 };

  it('stays put when the band is in view', () => {
    expect(scrollToReveal({ scrollTop: 100, top: 200, height: 100, ...band })).toBe(100);
  });

  it('moves up or down by as little as possible', () => {
    expect(scrollToReveal({ scrollTop: 300, top: 200, height: 100, ...band })).toBe(190);
    expect(scrollToReveal({ scrollTop: 0, top: 600, height: 100, ...band })).toBe(210);
    expect(scrollToReveal({ scrollTop: 50, top: 0, height: 100, ...band })).toBe(0);
  });
});

/** Where a block ends. */
const end = (block: { top: number; height: number } | undefined): number =>
  (block?.top ?? 0) + (block?.height ?? 0);

describe('layoutFlow with notes', () => {
  const note = (key: string, height: number) => ({ key, height, item: `note-${key}` });
  const withNotes = (
    key: string,
    items: ReturnType<typeof entries>,
    notes: ReturnType<typeof note>[],
    head?: number,
  ): LayoutSection<number, string, string> => ({
    ...section(key, items, head),
    notes,
  });

  it('puts a section’s notes under its last row, one gap apart', () => {
    const flow = layoutFlow<number, string, string>(
      [withNotes('a', entries(2, 1), [note('n1', 90), note('n2', 70)], 40)],
      OPTIONS,
    );
    expect(flow.blocks.map((block) => block.kind)).toEqual(['head', 'row', 'note', 'note']);
    const [head, row, first, second] = flow.blocks;
    expect(row?.top).toBe(head?.height);
    expect(first?.top).toBe(end(row) + OPTIONS.gap);
    expect(second?.top).toBe(end(first) + OPTIONS.gap);
    expect(flow.height).toBe(end(second));
  });

  it('lays out a section of one note alone, with no gap above it', () => {
    const flow = layoutFlow<number, string, string>(
      [withNotes('a', entries(0, 1), [note('n', 80)])],
      OPTIONS,
    );
    expect(flow.blocks).toEqual([{ kind: 'note', key: 'n', top: 0, height: 80, item: 'note-n' }]);
    expect(flow.height).toBe(80);
  });
});

describe('rowBreaks', () => {
  it('counts the tiles and the height of every row, a 0 closing every section', () => {
    // 1:1 tiles at 200 px: five fill 1000 at 192 (5 * 192 + 4 * 10 = 1000), so 12 tiles are 5 + 5 + two short, all at 192
    expect(rowBreaks([section('a', entries(12, 1))], OPTIONS)).toEqual([5, 192, 5, 192, 2, 192, 0]);
    expect(
      rowBreaks([section('a', entries(12, 1)), section('b', entries(5, 1, 12))], OPTIONS),
    ).toEqual([5, 192, 5, 192, 2, 192, 0, 5, 192, 0]);
    expect(rowBreaks([], OPTIONS)).toEqual([]);
  });
});

describe('nextRowHeight', () => {
  // 1:1 tiles, width 1000, gap 10: k to a row at 1010 / k - 10 (6 at 158, 5 at 192, 4 at 242.5, 3 at 327, 2 at 495);
  // the slider picks the k whose height is nearest: 5 up to 217, 4 up to 285, 3 up to 411, 2 above
  const RANGE = { min: 120, max: 720, step: 8, least: 24 };
  const rows = [section('a', entries(12, 1))];
  const next = (current: number, direction: 1 | -1, over = rows): number =>
    nextRowHeight(over, { ...OPTIONS, rowHeight: current }, direction, RANGE);

  it('goes to the first height on the grid at which the rows break differently', () => {
    // 224 is four to a row where 200 is five
    expect(next(200, 1)).toBe(224);
    // 176 is still five to a row; 168 is six
    expect(next(200, -1)).toBe(168);
  });

  it('never moves less than the least step, even when a nearer height would change the rows', () => {
    // 216 is five to a row and 224 four, but a press moves 24 px at least
    expect(next(216, 1)).toBe(240);
    expect(next(288, -1)).toBe(264);
  });

  it('lands on the end of the range when it is what changes the rows, and stays there', () => {
    expect(next(144, -1)).toBe(RANGE.min);
    expect(next(RANGE.min, -1)).toBe(RANGE.min);
    expect(next(600, 1)).toBe(600);
  });

  it('stays put when no height up to the end of the range changes the rows (the button is disabled)', () => {
    const three = [section('a', entries(3, 1))];
    // two tiles fill the row from 411 px on, up to the 720 end
    expect(next(500, 1, three)).toBe(500);
    expect(next(720, 1, three)).toBe(720);
    // below that, a row of three or four: every press changes the picture
    expect(next(200, 1, three)).toBe(224);
    expect(next(200, -1, three)).toBe(168);
  });

  it('stays put with no width measured yet', () => {
    expect(nextRowHeight(rows, { ...OPTIONS, width: 0 }, 1, RANGE)).toBe(OPTIONS.rowHeight);
  });
});

describe('tileAt', () => {
  // one full row of five tiles (192 high, 10 apart) and a short row of two under it
  const flow = layoutFlow([section('a', entries(7, 1))], OPTIONS);
  const keyAt = (x: number, y: number): string | undefined => tileAt(flow, x, y)?.place.key;

  it('gives a gap between tiles, and the room right of a short row, to the tile next to it', () => {
    // the 10 px between k0 (0–192) and k1 (202–394) is nearer to k0 at its start and to k1 at its end
    expect(keyAt(194, 50)).toBe('k0');
    expect(keyAt(201, 50)).toBe('k1');
    expect(keyAt(900, 250)).toBe('k6');
  });

  it('answers nothing between rows, above the first or below the last', () => {
    expect(keyAt(100, 195)).toBeUndefined();
    expect(keyAt(100, -1)).toBeUndefined();
    expect(keyAt(100, 5000)).toBeUndefined();
  });
});

describe('layoutFlow with a day heading', () => {
  it('stands above the head of its section, ends the rows of the day before and takes its own height', () => {
    const first = { ...section('a', entries(7, 1)), day: { height: 32, item: 'day-a' } };
    const second = { ...section('b', entries(7, 1, 7), 28), day: { height: 32, item: 'day-b' } };

    const flow = layoutFlow([first, second], OPTIONS);

    const kinds = flow.blocks.map((block) => block.kind);
    expect(kinds).toEqual(['head', 'row', 'row', 'head', 'head', 'row', 'row']);
    const [dayA, , lastA, dayB, headB] = flow.blocks;
    expect(dayA?.top).toBe(0);
    expect(dayB?.top).toBe((lastA?.top ?? 0) + (lastA?.height ?? 0) + OPTIONS.sectionGap);
    expect(headB?.top).toBe((dayB?.top ?? 0) + 32);
  });
});
