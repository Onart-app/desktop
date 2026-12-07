/** The longest side, in pixels, a contact sheet may have. */
export const SHEET_MAX_SIDE = 2048;
/** The gap between two cells of a contact sheet, in pixels. */
export const SHEET_GAP = 8;
/** The longest side of one cell: a sheet of one or two frames is not blown up past it. */
export const SHEET_MAX_CELL = 768;
/** The narrowest and widest cell shape (width / height) a sheet follows; a stranger frame is fitted inside it. */
const ASPECT_RANGE = { min: 0.25, max: 4 } as const;

/** The layout of a contact sheet: a grid of equal cells with a thin gap, near square as a whole. */
export interface SheetGrid {
  readonly columns: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly gap: number;
  /** The sheet's size in pixels. */
  readonly width: number;
  readonly height: number;
}

/**
 * The grid of a contact sheet of `count` frames whose cells have the shape `aspect` (width / height, the first frame's):
 * the columns that make the whole sheet near square, the rows to hold `count`, and the largest cell that keeps the
 * sheet within `SHEET_MAX_SIDE` (and a cell within `SHEET_MAX_CELL`). The grid is filled row by row.
 * @throws {RangeError} when `count` is not a whole number of at least 1.
 */
export function sheetGrid(count: number, aspect: number): SheetGrid {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError(`A contact sheet needs at least one frame, got ${String(count)}`);
  }
  const shape = Number.isFinite(aspect)
    ? Math.min(ASPECT_RANGE.max, Math.max(ASPECT_RANGE.min, aspect))
    : 1;
  const columns = Math.min(count, Math.max(1, Math.round(Math.sqrt(count / shape))));
  const rows = Math.ceil(count / columns);
  const roomFor = (cells: number): number =>
    Math.min(SHEET_MAX_CELL, Math.floor((SHEET_MAX_SIDE - SHEET_GAP * (cells - 1)) / cells));
  const roomWidth = roomFor(columns);
  const roomHeight = roomFor(rows);
  const cellWidth = Math.max(1, Math.min(roomWidth, Math.floor(roomHeight * shape)));
  const cellHeight = Math.max(1, Math.min(roomHeight, Math.floor(roomWidth / shape)));
  return {
    columns,
    rows,
    cellWidth,
    cellHeight,
    gap: SHEET_GAP,
    width: columns * cellWidth + SHEET_GAP * (columns - 1),
    height: rows * cellHeight + SHEET_GAP * (rows - 1),
  };
}
