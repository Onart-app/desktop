import { AppError, blockPlaced } from '@onart/contracts';

import type { Placement } from '@onart/contracts';

/** A row with its place in an order that runs from the highest `position` (shown first) to the lowest. */
export interface Placed<Id extends string> {
  readonly id: Id;
  readonly position: number;
}

const sameIds = <Id extends string>(rows: readonly Placed<Id>[], ids: readonly Id[]): boolean =>
  rows.length === ids.length && rows.every((row, index) => row.id === ids[index]);

/**
 * Places a block of rows in the user's own order: the one rule frames and projects share.
 * `rows` are every row of the order, highest position first; `block` names rows of it and comes out in the order the
 * rows already have, whatever order `block` lists them in. Returns only the positions to write:
 *  - `first` gives the block `max+n … max+1` and `last` gives it `min-1 … min-n` (no other row is written);
 *  - `before` / `after` an anchor builds the new full order and, at every index whose row changed, writes the position
 *    the index held before (right for any block, scattered or not).
 * A block that already stands where it is asked to is no change: the result is empty.
 * @throws {AppError} `INVALID_INPUT` for an anchor that is in the block or not in `rows`, or a block row not in `rows`.
 */
export const placeBlock = <Id extends string>(
  rows: readonly Placed<Id>[],
  block: readonly Id[],
  placement: Placement<Id>,
): Placed<Id>[] => {
  const wanted = new Set(block);
  const moving = rows.filter((row) => wanted.has(row.id)).map((row) => row.id);
  if (moving.length !== wanted.size) {
    throw new AppError('INVALID_INPUT', 'A frame or project to place is not in the order');
  }
  if ('to' in placement) {
    return placeAtEnd(rows, moving, placement.to);
  }
  const anchor = 'before' in placement ? placement.before : placement.after;
  if (wanted.has(anchor) || !rows.some((row) => row.id === anchor)) {
    throw new AppError(
      'INVALID_INPUT',
      `${anchor} cannot be the place of a block it is in, or it is not in the order`,
      {
        details: { anchor },
      },
    );
  }
  const next = blockPlaced(
    rows.map((row) => row.id),
    (id) => wanted.has(id),
    placement,
    (id) => id,
  );
  return next.flatMap((id, index) => {
    const held = rows[index];
    return held === undefined || held.id === id ? [] : [{ id, position: held.position }];
  });
};

const placeAtEnd = <Id extends string>(
  rows: readonly Placed<Id>[],
  moving: readonly Id[],
  end: 'first' | 'last',
): Placed<Id>[] => {
  if (moving.length === 0) {
    return [];
  }
  const edge = end === 'first' ? rows.slice(0, moving.length) : rows.slice(-moving.length);
  if (sameIds(edge, moving)) {
    return [];
  }
  const top = Math.max(...rows.map((row) => row.position));
  const bottom = Math.min(...rows.map((row) => row.position));
  const count = moving.length;
  return moving.map((id, index) => ({
    id,
    position: end === 'first' ? top + count - index : bottom - 1 - index,
  }));
};
