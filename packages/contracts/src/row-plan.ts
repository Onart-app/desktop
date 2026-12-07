/** What the plan reads of a tile: its width over height. */
export interface Plannable {
  aspect: number;
}

/** The sizes the rows are planned with, in CSS pixels. */
export interface PlanOptions {
  /** The content width. */
  width: number;
  /**
   * The slider's height in px, a target: a row takes tiles for as long as that brings its height, once it ends flush with
   * the width, nearer this.
   */
  rowHeight: number;
  /** The space between tiles. */
  gap: number;
}

/** A row decided but not placed: its tiles, the height they stand at and whether it is full (ends flush with the width). */
export interface RowPlan<T> {
  tiles: T[];
  height: number;
  full: boolean;
}

/** The ratio used when a tile reports none that makes sense. */
const SQUARE = 1;

/** A tile's width over height, a square when it has none that makes sense. */
export const aspectOf = (tile: Plannable): number =>
  Number.isFinite(tile.aspect) && tile.aspect > 0 ? tile.aspect : SQUARE;

/** The height at which `count` tiles whose aspects add up to `sum` fill the width. */
const fillHeight = (sum: number, count: number, options: PlanOptions): number =>
  (options.width - options.gap * (count - 1)) / sum;

/** How far from the target the fill height of `count` tiles whose aspects add up to `sum` is. */
const offTarget = (sum: number, count: number, options: PlanOptions): number =>
  Math.abs(fillHeight(sum, count, options) - options.rowHeight);

/** A row being cut: how many tiles it holds and their aspects added up. */
interface Cut {
  count: number;
  sum: number;
}

/**
 * The row that starts at the tile `aspectAt(0)` (`aspectAt` gives the aspect of its n-th tile, undefined past the last one): the
 * fill height falls with every tile added, so the row is as long as each tile brings that height nearer the target, and the
 * first that does not ends it. It reads the tiles of the row and the one after, never further.
 */
function cutRow(aspectAt: (index: number) => number | undefined, options: PlanOptions): Cut {
  let count = 0;
  let sum = 0;
  for (let next = aspectAt(0); next !== undefined; next = aspectAt(count)) {
    const fits = options.width - options.gap * count > 0;
    const nearer = offTarget(sum + next, count + 1, options) < offTarget(sum, count, options);
    if (count > 0 && !(fits && nearer)) {
      break;
    }
    sum += next;
    count += 1;
  }
  return { count, sum };
}

/**
 * The row that ends the section. When its tiles, repeated in their own mix (their mean aspect), would have filled a longer
 * row nearer the target, it is short: it keeps the height that full row has, left-aligned and never stretched, so it stands
 * as big as the rows above it. Otherwise it fills the width like any other.
 */
function lastRow<T extends Plannable>(row: T[], cut: Cut, options: PlanOptions): RowPlan<T> {
  const mean = cut.sum / cut.count;
  const whole = cutRow(() => mean, options);
  return whole.count > cut.count
    ? { tiles: row, height: fillHeight(whole.sum, whole.count, options), full: false }
    : { tiles: row, height: fillHeight(cut.sum, cut.count, options), full: true };
}

/** The row that starts at `tiles[start]`, and whether it ends the section. */
function planRow<T extends Plannable>(
  tiles: readonly T[],
  start: number,
  options: PlanOptions,
): RowPlan<T> {
  const cut = cutRow((index) => {
    const tile = tiles[start + index];
    return tile === undefined ? undefined : aspectOf(tile);
  }, options);
  const row = tiles.slice(start, start + cut.count);
  return start + cut.count < tiles.length
    ? { tiles: row, height: fillHeight(cut.sum, cut.count, options), full: true }
    : lastRow(row, cut, options);
}

/**
 * Cuts one section's tiles, in their order, into continuous rows. A row holds mixed shapes and ends flush with the width
 * at the height nearest the target; only the last row may be short (`lastRow`). A row depends on its own tiles and the
 * one after, so tiles appended at the end change the last row alone. Nothing is cropped and the order never changes.
 */
export function planRows<T extends Plannable>(
  tiles: readonly T[],
  options: PlanOptions,
): RowPlan<T>[] {
  const plans: RowPlan<T>[] = [];
  for (let start = 0; start < tiles.length;) {
    const plan = planRow(tiles, start, options);
    plans.push(plan);
    start += plan.tiles.length;
  }
  return plans;
}
