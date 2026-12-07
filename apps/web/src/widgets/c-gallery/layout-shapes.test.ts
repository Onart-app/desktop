import { describe, expect, it } from 'vitest';

import { OPTIONS, rowsOf, section } from './layout-fixtures.ts';

import { layoutFlow } from './layout.ts';

import type { RowBlock } from './layout.ts';

/** `[count, aspect]` runs as a flat list of aspects, in order. */
const runs = (...parts: [number, number][]): number[] =>
  parts.flatMap(([count, aspect]) => Array.from({ length: count }, () => aspect));

/** The aspects of a real project's active main frames in own order, newest first. */
const MIXED = runs(
  [1, 0.6875],
  [8, 0.6897],
  [5, 0.6667],
  [14, 1.7778],
  [3, 1.3333],
  [1, 1.7778],
  [3, 1.3333],
  [4, 1.7778],
  [1, 0.7969],
  [2, 1.7778],
  [1, 1.7918],
  [1, 0.6719],
  [1, 0.6665],
  [1, 0.6719],
  [3, 1.3214],
  [1, 1.7917],
  [9, 1.3214],
  [13, 1.7917],
  [24, 0.8056],
  [3, 0.6667],
  [2, 0.8056],
  [12, 1.3214],
  [6, 1.0],
  [45, 1.3214],
);

/** Entries named `s0…` of these aspects, in order. */
const ofAspects = (aspects: readonly number[], from = 0) =>
  aspects.map((aspect, i) => ({ key: `s${String(from + i)}`, aspect, item: from + i }));

/** Every tile of the flow as `{ key, width, height }`, the height being its row's. */
const boxes = (blocks: readonly { kind: string }[]) =>
  rowsOf(blocks).flatMap((row) =>
    row.tiles.map((tile) => ({ key: tile.key, width: tile.width, height: row.height })),
  );

/** The edge of the last tile of a row. */
const rightEdge = (row: RowBlock<number> | undefined): number =>
  (row?.tiles.at(-1)?.left ?? 0) + (row?.tiles.at(-1)?.width ?? 0);

const WIDTHS = [390, 640, 1000, 1280, 1920];
const SLIDERS = [120, 160, 200, 248, 320, 440, 600, 720];

describe('continuous rows', () => {
  it('fills every row edge to edge but a section’s last, whatever the mix, width and slider', () => {
    const own = ofAspects(MIXED);
    for (const width of WIDTHS) {
      for (const rowHeight of SLIDERS) {
        const flow = layoutFlow(
          [
            section('a', own.slice(0, 90)),
            section('b', own.slice(90, 130)),
            section('c', own.slice(130)),
          ],
          { ...OPTIONS, width, rowHeight },
        );
        const rows = rowsOf(flow.blocks);
        const lasts = new Set(
          ['a', 'b', 'c'].map((key) => rows.filter((row) => row.key.startsWith(`${key}#`)).at(-1)),
        );
        const where = `${String(width)} / ${String(rowHeight)}`;
        for (const row of rows.filter((one) => !lasts.has(one))) {
          expect(rightEdge(row), where).toBe(width);
        }
        // nothing is lost or reordered
        expect(
          boxes(flow.blocks).map((box) => box.key),
          where,
        ).toEqual(own.map((one) => one.key));
      }
    }
  });

  it('keeps full rows near the slider’s height on a real project’s order', () => {
    for (const width of [1000, 1280, 1920]) {
      for (const rowHeight of [120, 160, 200, 248]) {
        const rows = rowsOf(
          layoutFlow([section('a', ofAspects(MIXED))], { ...OPTIONS, width, rowHeight }).blocks,
        );
        for (const row of rows.slice(0, -1)) {
          expect(
            Math.abs(row.height - rowHeight) / rowHeight,
            `${String(width)} / ${String(rowHeight)}`,
          ).toBeLessThan(0.25);
        }
      }
    }
  });

  it('puts tiles of different shapes in one row', () => {
    const [first] = rowsOf(
      layoutFlow(
        [section('a', ofAspects(runs([1, 1], [1, 16 / 9], [1, 1], [1, 16 / 9], [8, 1])))],
        OPTIONS,
      ).blocks,
    );
    expect(first?.tiles.map((tile) => tile.key).slice(0, 4)).toEqual(['s0', 's1', 's2', 's3']);
    expect(rightEdge(first)).toBe(OPTIONS.width);
  });

  it('gives a run of one shape one size over many rows, the short last row included', () => {
    for (const aspect of [1, 4 / 3, 16 / 9, 0.6667]) {
      for (const width of WIDTHS) {
        for (const rowHeight of SLIDERS) {
          const flow = layoutFlow([section('a', ofAspects(runs([37, aspect])))], {
            ...OPTIONS,
            width,
            rowHeight,
          });
          const all = boxes(flow.blocks);
          const where = `${String(aspect)} at ${String(width)} / ${String(rowHeight)}`;
          expect(new Set(all.map((box) => box.height)).size, where).toBe(1);
          const widths = all.map((box) => box.width);
          // edges are rounded cumulatively: the widths differ by a pixel at most
          expect(Math.max(...widths) - Math.min(...widths), where).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('gives a short last row the height a full row of its own mix has', () => {
    // 1.2 and 1.6 are a mix of mean 1.4: their short row is as high as a row of 1.4 tiles
    const mixed = rowsOf(
      layoutFlow([section('a', ofAspects([...runs([8, 1.4]), 1.2, 1.6]))], OPTIONS).blocks,
    );
    const uniform = rowsOf(layoutFlow([section('a', ofAspects(runs([8, 1.4])))], OPTIONS).blocks);
    const short = mixed.at(-1);
    expect(short?.tiles.map((tile) => tile.key)).toEqual(['s8', 's9']);
    expect(short?.height).toBe(uniform[0]?.height);
    expect(rightEdge(short)).toBeLessThan(OPTIONS.width);
  });

  it('moves nothing above when a page is appended', () => {
    const aspects = runs([9, 1], [5, 16 / 9], [11, 1], [2, 4 / 3], [23, 1]);
    const whole = rowsOf(layoutFlow([section('a', ofAspects(aspects))], OPTIONS).blocks);
    for (const cut of [10, 17, 24, 33, 40]) {
      const head = rowsOf(
        layoutFlow([section('a', ofAspects(aspects.slice(0, cut)))], OPTIONS).blocks,
      );
      // only the row the page continues may change
      expect(whole.slice(0, head.length - 1), String(cut)).toEqual(head.slice(0, -1));
    }
  });
});
