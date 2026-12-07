import { aspectOf, planRows } from '@onart/contracts';

import type { PlanOptions, RowPlan } from '@onart/contracts';
import type { Arrow } from '../../shared/lib/index.ts';

/** A tile to place: its key, its width over height and whatever the caller wants back with it. */
export interface LayoutEntry<E> {
  key: string;
  aspect: number;
  item: E;
}

/** A block of text under a section's tiles (an agent's note) of a height known up front, so the flow can skip what is off screen. */
export interface LayoutNote<N> {
  key: string;
  height: number;
  item: N;
}

/**
 * A run of tiles, optionally under a head of a known height (the head's own gap below it included) and
 * followed by notes. A section of notes alone is allowed (a note about no request). A `day` heading stands above the
 * head: a day's first section carries it, so the rows of the day before end where it begins.
 */
export interface LayoutSection<E, H, N = never> {
  key: string;
  day?: { height: number; item: H };
  head?: { height: number; item: H };
  entries: readonly LayoutEntry<E>[];
  notes?: readonly LayoutNote<N>[];
}

/** The sizes a flow is laid out with, in CSS pixels. */
export interface LayoutOptions extends PlanOptions {
  /** The extra space between two sections. */
  sectionGap: number;
}

/** A tile's box inside its row. */
export interface TilePlace<E> {
  key: string;
  item: E;
  left: number;
  width: number;
}

/** One row of tiles at one height. */
export interface RowBlock<E> {
  kind: 'row';
  key: string;
  top: number;
  height: number;
  tiles: TilePlace<E>[];
}

/** A section's head, or the heading of the day it opens. */
export interface HeadBlock<H> {
  kind: 'head';
  key: string;
  top: number;
  height: number;
  item: H;
}

/** A note, placed under the tiles of its section. */
export interface NoteBlock<N> {
  kind: 'note';
  key: string;
  top: number;
  height: number;
  item: N;
}

/** A head, a row or a note, placed. */
export type Block<E, H, N = never> = HeadBlock<H> | RowBlock<E> | NoteBlock<N>;

/** Everything laid out: the blocks top to bottom and the total height. */
export interface Flow<E, H, N = never> {
  blocks: Block<E, H, N>[];
  height: number;
}

/**
 * Places `row` (a full row or a short one) at height `height`. Edges are rounded cumulatively from the left
 * so neighbours never overlap or leave a gap, a full row ends flush with the width, and a short row is the
 * start of the full row it stands as big as: the same tile gets the same width in both.
 */
function placeRow<E>(
  row: readonly LayoutEntry<E>[],
  height: number,
  full: boolean,
  options: LayoutOptions,
): TilePlace<E>[] {
  const tiles: TilePlace<E>[] = [];
  let x = 0;
  row.forEach((entry, index) => {
    const exact = aspectOf(entry) * height;
    const left = Math.round(x);
    const right = full && index === row.length - 1 ? options.width : Math.round(x + exact);
    tiles.push({ key: entry.key, item: entry.item, left, width: Math.max(1, right - left) });
    x += exact + options.gap;
  });
  return tiles;
}

/** Where a row ends, `fallback` without one. */
const end = (row: RowBlock<unknown> | undefined, fallback: number): number =>
  row === undefined ? fallback : row.top + row.height;

/** Stacks the rows `plans` (`planRows`) of the section `key` from `top`, one gap apart. */
function layoutRows<E>(
  key: string,
  plans: readonly RowPlan<LayoutEntry<E>>[],
  top: number,
  options: LayoutOptions,
): RowBlock<E>[] {
  let y = top;
  return plans.map((plan, index): RowBlock<E> => {
    const height = Math.round(plan.height);
    const tiles = placeRow(plan.tiles, plan.height, plan.full, options);
    const row: RowBlock<E> = { kind: 'row', key: `${key}#${String(index)}`, top: y, height, tiles };
    y += height + options.gap;
    return row;
  });
}

/**
 * Continuous rows of mixed shapes: every tile keeps its own proportions, a row takes tiles while that brings its height,
 * once it ends flush with the width, nearer the slider's, and only a section's last row may be short, at the height a full
 * row of its own mix would have (`planRows`). A section's notes follow its rows, one gap apart. Heads, rows and notes are
 * stacked in `blocks` with their tops, so the gallery can draw only the ones in view.
 */
export function layoutFlow<E, H, N = never>(
  sections: readonly LayoutSection<E, H, N>[],
  options: LayoutOptions,
): Flow<E, H, N> {
  const blocks: Block<E, H, N>[] = [];
  if (options.width <= 0 || options.rowHeight <= 0) {
    return { blocks, height: 0 };
  }
  let y = 0;
  const shown = sections.filter((one) => one.entries.length > 0 || (one.notes?.length ?? 0) > 0);
  for (const section of shown) {
    y += blocks.length > 0 ? options.sectionGap : 0;
    if (section.day !== undefined) {
      const { height, item } = section.day;
      blocks.push({ kind: 'head', key: `${section.key}#day`, top: y, height, item });
      y += height;
    }
    if (section.head !== undefined) {
      const { height, item } = section.head;
      blocks.push({ kind: 'head', key: `${section.key}#head`, top: y, height, item });
      y += height;
    }
    let placed = section.entries.length > 0;
    if (placed) {
      const rows = layoutRows(section.key, planRows(section.entries, options), y, options);
      blocks.push(...rows);
      y = end(rows.at(-1), y);
    }
    for (const note of section.notes ?? []) {
      y += placed ? options.gap : 0;
      blocks.push({ kind: 'note', key: note.key, top: y, height: note.height, item: note.item });
      y += note.height;
      placed = true;
    }
  }
  return { blocks, height: Math.max(0, y) };
}

/**
 * The blocks that intersect the band `[from, to)` of the scroll area, as an inclusive index range
 * (`first > last` when none do). Binary search over the stacked tops: cost is log of the block count.
 */
export function blockRange<E, H, N>(
  flow: Flow<E, H, N>,
  from: number,
  to: number,
): { first: number; last: number } {
  const { blocks } = flow;
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const block = blocks[mid];
    if (block !== undefined && block.top + block.height <= from) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  const first = low;
  high = blocks.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const block = blocks[mid];
    if (block !== undefined && block.top < to) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return { first, last: low - 1 };
}

/** Where a tile is: its row and its box. */
export interface TileSpot<E> {
  row: RowBlock<E>;
  place: TilePlace<E>;
}

/** The rows of a flow, in order. */
function rowsOf<E, H, N>(flow: Flow<E, H, N>): RowBlock<E>[] {
  return flow.blocks.filter((block): block is RowBlock<E> => block.kind === 'row');
}

/**
 * The tile at a point of the flow (`x` from its left edge, `y` from its top), or undefined between rows or past the last one. In a
 * row's height the nearest tile answers, so a gap between tiles, or room right of a short last row, belongs to the tile next to it.
 * It reads the layout, not the DOM: a drag asks it of a layout that does not move under the pointer.
 */
export function tileAt<E, H, N>(
  flow: Flow<E, H, N>,
  x: number,
  y: number,
): TileSpot<E> | undefined {
  const row = rowsOf(flow).find((block) => y >= block.top && y < block.top + block.height);
  if (row === undefined) {
    return undefined;
  }
  let best: TilePlace<E> | undefined;
  let bestDistance = Infinity;
  for (const tile of row.tiles) {
    const distance = Math.max(tile.left - x, x - (tile.left + tile.width), 0);
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  return best === undefined ? undefined : { row, place: best };
}

/** Finds the row and box of the tile with `key`, or undefined. */
export function findTile<E, H, N>(flow: Flow<E, H, N>, key: string): TileSpot<E> | undefined {
  for (const row of rowsOf(flow)) {
    const place = row.tiles.find((tile) => tile.key === key);
    if (place !== undefined) {
      return { row, place };
    }
  }
  return undefined;
}

/** The tile of the next (or previous) row nearest in the middle to `current`. */
function nearestInRow<E>(target: RowBlock<E>, current: TilePlace<E>): TileSpot<E> | undefined {
  const middle = current.left + current.width / 2;
  let best: TilePlace<E> | undefined;
  let bestDistance = Infinity;
  for (const tile of target.tiles) {
    const distance = Math.abs(tile.left + tile.width / 2 - middle);
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  return best === undefined ? undefined : { row: target, place: best };
}

/** One step left or right in reading order: along the row, then on to the neighbouring row's end. */
function stepAlong<E>(
  rows: readonly RowBlock<E>[],
  at: number,
  index: number,
  step: -1 | 1,
): TileSpot<E> | undefined {
  const here = rows[at];
  const inRow = here?.tiles[index + step];
  if (here !== undefined && inRow !== undefined) {
    return { row: here, place: inRow };
  }
  const other = rows[at + step];
  const place = step < 0 ? other?.tiles.at(-1) : other?.tiles[0];
  return other === undefined || place === undefined ? undefined : { row: other, place };
}

/**
 * The tile an arrow key moves to from the tile `key`, or undefined at an edge. Left and right walk the
 * tiles in reading order across rows and groups; up and down go to the neighbouring row and take the
 * tile whose middle is nearest to this one's.
 */
export function neighbour<E, H, N>(
  flow: Flow<E, H, N>,
  key: string,
  direction: Arrow,
): TileSpot<E> | undefined {
  const rows = rowsOf(flow);
  const at = rows.findIndex((row) => row.tiles.some((tile) => tile.key === key));
  const index = rows[at]?.tiles.findIndex((tile) => tile.key === key) ?? -1;
  const current = rows[at]?.tiles[index];
  if (current === undefined) {
    return undefined;
  }
  if (direction === 'left' || direction === 'right') {
    return stepAlong(rows, at, index, direction === 'left' ? -1 : 1);
  }
  const target = rows[at + (direction === 'up' ? -1 : 1)];
  return target === undefined ? undefined : nearestInRow(target, current);
}

/** A band of the scroll area and the view over it, for `scrollToReveal`. */
export interface RevealBand {
  scrollTop: number;
  viewHeight: number;
  /** The band to bring into view: its top and height. */
  top: number;
  height: number;
  /** Extra room to leave around it. */
  margin: number;
}

/** The scroll position that brings the band into the view, moving as little as possible. */
export function scrollToReveal({ scrollTop, viewHeight, top, height, margin }: RevealBand): number {
  if (top - margin < scrollTop) {
    return Math.max(0, top - margin);
  }
  if (top + height + margin > scrollTop + viewHeight) {
    return top + height + margin - viewHeight;
  }
  return scrollTop;
}

/**
 * How the rows of the flow break at the options' row height: for each row its tile count and its rounded height,
 * section after section (a `0` closes a section). Two heights of the slider with the same answer lay the same rows
 * out, which is what the gallery's − / + steps look for: where the rows break changes in steps, and between steps
 * nothing moves.
 */
export function rowBreaks<E, H, N>(
  sections: readonly LayoutSection<E, H, N>[],
  options: LayoutOptions,
): number[] {
  const breaks: number[] = [];
  for (const section of sections) {
    for (const row of planRows(section.entries, options)) {
      breaks.push(row.tiles.length, Math.round(row.height));
    }
    breaks.push(0);
  }
  return breaks;
}

/** The steps of `nextRowHeight`: the range, the grid the heights lie on and the least a step moves. */
export interface RowStepRange {
  min: number;
  max: number;
  /** The grid of heights tried, in px. */
  step: number;
  /** The first height tried: the step never moves less than this. */
  least: number;
}

/**
 * The height a press of «+» (`direction` 1) or «−» (-1) goes to: the nearest one at least `range.least` away, on the
 * `range.step` grid and inside the range, at which the rows break differently (`rowBreaks`), so a press always
 * changes the picture, as a photo gallery's zoom does, instead of moving the slider through heights that lay the
 * same rows out. `current` itself when no height up to the end of the range does (the rows are as wide as the
 * gallery allows, or the range is spent), which is when the button is disabled.
 */
export function nextRowHeight<E, H, N>(
  sections: readonly LayoutSection<E, H, N>[],
  options: LayoutOptions,
  direction: 1 | -1,
  range: RowStepRange,
): number {
  const { width, gap, sectionGap, rowHeight: current } = options;
  if (width <= 0) {
    return current;
  }
  const here = rowBreaks(sections, options).join();
  const bound = direction > 0 ? range.max : range.min;
  for (let height = current + direction * range.least; ; height += direction * range.step) {
    const clamped = Math.min(range.max, Math.max(range.min, height));
    if (rowBreaks(sections, { width, gap, sectionGap, rowHeight: clamped }).join() !== here) {
      return clamped;
    }
    if (clamped === bound) {
      return current;
    }
  }
}
