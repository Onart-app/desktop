import { describe, expect, it } from 'vitest';

import { SHEET_GAP, SHEET_MAX_CELL, SHEET_MAX_SIDE, sheetGrid } from './sheet-grid.ts';

describe('sheetGrid', () => {
  it.each([
    [1, 1, 1, 1],
    [2, 1, 1, 2],
    [4, 1, 2, 2],
    [5, 1, 2, 3],
    [9, 1, 3, 3],
    [10, 1, 3, 4],
    [4, 16 / 9, 2, 2],
    [2, 16 / 9, 1, 2],
  ])('puts %i frames of shape %f into %i columns and %i rows', (count, aspect, columns, rows) => {
    expect(sheetGrid(count, aspect)).toMatchObject({ columns, rows });
  });

  it('sizes the sheet from its cells and the gaps, within the longest side and the cell limit', () => {
    for (const count of [1, 3, 4, 7, 20, 64]) {
      const grid = sheetGrid(count, 1);
      expect(grid.width).toBe(grid.columns * grid.cellWidth + SHEET_GAP * (grid.columns - 1));
      expect(grid.height).toBe(grid.rows * grid.cellHeight + SHEET_GAP * (grid.rows - 1));
      expect(Math.max(grid.width, grid.height)).toBeLessThanOrEqual(SHEET_MAX_SIDE);
      expect(grid.cellWidth).toBeLessThanOrEqual(SHEET_MAX_CELL);
      expect(grid.columns * grid.rows).toBeGreaterThanOrEqual(count);
    }
  });

  it('keeps the shape of a wide frame in its cell', () => {
    const grid = sheetGrid(4, 16 / 9);
    expect(grid.cellWidth / grid.cellHeight).toBeCloseTo(16 / 9, 1);
  });

  it('refuses a sheet of no frames', () => {
    expect(() => sheetGrid(0, 1)).toThrow(RangeError);
  });
});
