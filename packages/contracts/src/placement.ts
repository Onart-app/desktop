/** Where a block goes in an order: the start or the end, or right before / after an anchor row (not in the block). */
export type Placement<Id extends string> =
  { readonly to: 'first' | 'last' } | { readonly before: Id } | { readonly after: Id };

/** The placement an order input carries (`to` | `before` | `after`), without the rest of the input. */
export const placementOf = <Id extends string>(input: Placement<Id>): Placement<Id> =>
  'to' in input
    ? { to: input.to }
    : 'before' in input
      ? { before: input.before }
      : { after: input.after };

/** The row a placement is relative to, or `undefined` for the start or the end. */
export const anchorOf = <Id extends string>(placement: Placement<Id>): Id | undefined =>
  'before' in placement ? placement.before : 'after' in placement ? placement.after : undefined;

/**
 * The one rule of placing a block in the user's own order, as a list: `rows` with the rows `inBlock`
 * names taken out and put, in the order they already have, at the start, the end, or right before / after the anchor `keyOf` finds. The
 * core writes positions from it (`placeBlock`), the SPA draws the block at its place and its fakes answer with it. An anchor that is in
 * the block or not in `rows` leaves the order as it is (the core refuses that call before it comes here).
 */
export function blockPlaced<Row, Id extends string>(
  rows: readonly Row[],
  inBlock: (row: Row) => boolean,
  placement: Placement<Id>,
  keyOf: (row: Row) => Id,
): Row[] {
  const block = rows.filter(inBlock);
  const rest = rows.filter((row) => !inBlock(row));
  if ('to' in placement) {
    return placement.to === 'first' ? [...block, ...rest] : [...rest, ...block];
  }
  const anchor = 'before' in placement ? placement.before : placement.after;
  const found = rest.findIndex((row) => keyOf(row) === anchor);
  if (found === -1) {
    return [...rows];
  }
  const at = found + ('after' in placement ? 1 : 0);
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}
