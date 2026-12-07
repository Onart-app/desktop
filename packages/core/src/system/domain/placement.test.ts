import { describe, expect, it } from 'vitest';

import { placeBlock } from './placement.ts';

import type { Placed } from './placement.ts';

/** Rows a..e, highest position first: a=50 … e=10. */
const rows: Placed<string>[] = ['a', 'b', 'c', 'd', 'e'].map((id, index) => ({
  id,
  position: 50 - index * 10,
}));

/** The order after the writes, highest first (ids). */
const after = (writes: readonly Placed<string>[]): string[] => {
  const next = new Map(rows.map((row) => [row.id, row.position]));
  for (const write of writes) {
    next.set(write.id, write.position);
  }
  return [...next].toSorted((x, y) => y[1] - x[1]).map(([id]) => id);
};

describe('placeBlock', () => {
  it('first: the block takes max+n … max+1 in its own order and nothing else is written', () => {
    const writes = placeBlock(rows, ['d', 'b'], { to: 'first' });
    expect(writes).toEqual([
      { id: 'b', position: 52 },
      { id: 'd', position: 51 },
    ]);
    expect(after(writes)).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('last: the block takes min-1 … min-n', () => {
    const writes = placeBlock(rows, ['b', 'd'], { to: 'last' });
    expect(writes).toEqual([
      { id: 'b', position: 9 },
      { id: 'd', position: 8 },
    ]);
    expect(after(writes)).toEqual(['a', 'c', 'e', 'b', 'd']);
  });

  it('before an anchor writes only the indexes whose row changed, with the position the index held', () => {
    const writes = placeBlock(rows, ['e'], { before: 'b' });
    expect(after(writes)).toEqual(['a', 'e', 'b', 'c', 'd']);
    expect(writes.map((write) => write.id).toSorted()).toEqual(['b', 'c', 'd', 'e']);
    // the positions in use are the same set as before: nothing outside 10..50 appears
    expect(writes.every((write) => write.position >= 10 && write.position <= 50)).toBe(true);
  });

  it('after an anchor, moving a row down', () => {
    expect(after(placeBlock(rows, ['a'], { after: 'c' }))).toEqual(['b', 'c', 'a', 'd', 'e']);
  });

  it('keeps a scattered block in its own order, whatever order it is listed in', () => {
    const writes = placeBlock(rows, ['e', 'a', 'c'], { after: 'd' });
    expect(after(writes)).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(after(placeBlock(rows, ['c', 'a'], { before: 'e' }))).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('is no change for a block already in place', () => {
    expect(placeBlock(rows, ['a', 'b'], { to: 'first' })).toEqual([]);
    expect(placeBlock(rows, ['d', 'e'], { to: 'last' })).toEqual([]);
    expect(placeBlock(rows, ['b'], { before: 'c' })).toEqual([]);
    expect(placeBlock(rows, ['c'], { after: 'b' })).toEqual([]);
    expect(placeBlock(rows, ['b', 'c'], { after: 'a' })).toEqual([]);
  });

  it('refuses an anchor inside the block, an unknown anchor and a block row that is not in the order', () => {
    expect(() => placeBlock(rows, ['a', 'b'], { before: 'b' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
    expect(() => placeBlock(rows, ['a'], { after: 'zz' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
    expect(() => placeBlock(rows, ['zz'], { to: 'first' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
  });

  it('works on negative positions: first is above the highest, last below the lowest', () => {
    const low: Placed<string>[] = [
      { id: 'x', position: -2 },
      { id: 'y', position: -5 },
    ];
    expect(placeBlock(low, ['y'], { to: 'first' })).toEqual([{ id: 'y', position: -1 }]);
    expect(placeBlock(low, ['x'], { to: 'last' })).toEqual([{ id: 'x', position: -6 }]);
  });
});
