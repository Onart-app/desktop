import type { Arrow } from '../../shared/lib/index.ts';

/** Where the focus is in the settings popover: the name, the colour grid, the icon search, the icon grid, the «Місце» row's buttons, or the delete row. */
export interface LookSpot {
  zone: 'name' | 'colors' | 'search' | 'icons' | 'place' | 'remove';
  index: number;
}

/** How many of each the popover holds. */
interface LookCounts {
  colors: number;
  icons: number;
  /** How many buttons the «Місце» row draws (0: the row has none, «Змінити…», and «Як усталено» with an own place): ↓ from the icons ends on the first. */
  place: number;
  /** The delete row is drawn: ↓ from the icons (or from the place row, when it has no buttons) ends on it. */
  remove: boolean;
}

/** The cells per row of both grids (the icon pager rounds to it): the colours fill one row, and the icon in column `c` stands under the swatch `c`. */
export const LOOK_COLUMNS = 10;

/** The step of ← and → along a row. */
const ALONG: Readonly<Partial<Record<Arrow, number>>> = { left: -1, right: 1 };

/** The step of an arrow along a row: -1, 1, or 0 for any other key. */
const alongOf = (key: Arrow | null): number => (key === null ? 0 : (ALONG[key] ?? 0));

/** The name: ↓ goes to the first swatch (← → ↑ are the field's own). */
function fromName(key: Arrow | null): LookSpot | null {
  return key === 'down' ? { zone: 'colors', index: 0 } : null;
}

/**
 * The colour grid: ← → along a row, ↑ ↓ along a column; ↑ from the first row to the name; ↓ from the last row of the column
 * into the icon search.
 */
function fromColors(key: Arrow | null, index: number, counts: LookCounts): LookSpot | null {
  if (key === 'up') {
    return index < LOOK_COLUMNS
      ? { zone: 'name', index: 0 }
      : { zone: 'colors', index: index - LOOK_COLUMNS };
  }
  if (key === 'down') {
    const below = index + LOOK_COLUMNS;
    return below < counts.colors ? { zone: 'colors', index: below } : { zone: 'search', index: 0 };
  }
  const next = index + alongOf(key);
  const leftRow = Math.floor(next / LOOK_COLUMNS) !== Math.floor(index / LOOK_COLUMNS);
  return next === index || next < 0 || next >= counts.colors || leftRow
    ? null
    : { zone: 'colors', index: next };
}

/** The swatch the icon search goes up to: the last swatch of the column `column`. */
function lastSwatchOf(column: number, colors: number): number {
  const last = Math.floor((colors - 1) / LOOK_COLUMNS) * LOOK_COLUMNS + column;
  return last < colors ? last : last - LOOK_COLUMNS;
}

/** The step of an arrow in the icon grid: a row up or down, or one cell along; 0 for any other key. */
function iconStep(key: Arrow | null): number {
  return key === 'up' ? -LOOK_COLUMNS : key === 'down' ? LOOK_COLUMNS : alongOf(key);
}

/** What follows the icons going down: the «Місце» row's first button, else the delete row, else nothing. */
function belowIcons(counts: LookCounts): LookSpot | null {
  if (counts.place > 0) {
    return { zone: 'place', index: 0 };
  }
  return counts.remove ? { zone: 'remove', index: 0 } : null;
}

/** What precedes the «Місце» and delete rows going up: the last icon drawn, or the search when it found none. */
function aboveIcons(counts: LookCounts): LookSpot {
  return counts.icons > 0
    ? { zone: 'icons', index: counts.icons - 1 }
    : { zone: 'search', index: 0 };
}

/** The icon search: ↑ goes to the first colour of the last row, ↓ to the first icon (past the grid when the search found none); ← → are the field's own. */
function fromSearch(key: Arrow | null, counts: LookCounts): LookSpot | null {
  if (key === 'up') {
    return { zone: 'colors', index: lastSwatchOf(0, counts.colors) };
  }
  if (key === 'down') {
    return counts.icons > 0 ? { zone: 'icons', index: 0 } : belowIcons(counts);
  }
  return null;
}

/** The icon grid: ← → along a row (never onto the next one), ↑ ↓ along a column, ↑ from the first row back to the search, ↓ from the last into the delete row. */
function fromIcons(key: Arrow | null, index: number, counts: LookCounts): LookSpot | null {
  if (key === 'up' && index < LOOK_COLUMNS) {
    return { zone: 'search', index: 0 };
  }
  const step = iconStep(key);
  const next = index + step;
  if (key === 'down' && next >= counts.icons) {
    return belowIcons(counts);
  }
  const leftRow =
    Math.abs(step) === 1 && Math.floor(next / LOOK_COLUMNS) !== Math.floor(index / LOOK_COLUMNS);
  return step === 0 || next < 0 || next >= counts.icons || leftRow
    ? null
    : { zone: 'icons', index: next };
}

/** The «Місце» row's buttons: ← → between them, ↑ back to the last icon row, ↓ to the delete row when it is drawn. */
function fromPlace(key: Arrow | null, index: number, counts: LookCounts): LookSpot | null {
  if (key === 'up') {
    return aboveIcons(counts);
  }
  if (key === 'down') {
    return counts.remove ? { zone: 'remove', index: 0 } : null;
  }
  const next = index + alongOf(key);
  return next === index || next < 0 || next >= counts.place ? null : { zone: 'place', index: next };
}

/**
 * Where an arrow key takes the focus in the settings popover: ← → along a row of the colours or of the icons
 * (stopping at the ends), ↑ ↓ along their columns, from the last colour row down to the icon search (↑ comes back) and from it down to the first icon, and from the first
 * colour row up to the name, from which ↓ comes back, and from the icons' last row down to the delete row (↑ comes back). `key` is the arrow the press names (`arrowOf`); `null` for any other key,
 * or a move that stays put.
 */
export function lookMove(key: Arrow | null, at: LookSpot, counts: LookCounts): LookSpot | null {
  if (at.zone === 'name') {
    return fromName(key);
  }
  if (at.zone === 'place') {
    return fromPlace(key, at.index, counts);
  }
  if (at.zone === 'remove') {
    if (key !== 'up') {
      return null;
    }
    return counts.place > 0 ? { zone: 'place', index: 0 } : aboveIcons(counts);
  }
  if (at.zone === 'search') {
    return fromSearch(key, counts);
  }
  return at.zone === 'colors'
    ? fromColors(key, at.index, counts)
    : fromIcons(key, at.index, counts);
}
