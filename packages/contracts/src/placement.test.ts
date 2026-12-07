import { describe, expect, it } from 'vitest';

import { blockPlaced } from './placement.ts';

const ids = ['a', 'b', 'c', 'd', 'e'];
const place = (block: string[], placement: Parameters<typeof blockPlaced<string, string>>[2]) =>
  blockPlaced(
    ids,
    (id) => block.includes(id),
    placement,
    (id) => id,
  );

describe('blockPlaced', () => {
  it('puts the block first or last, keeping the order its rows already have', () => {
    expect(place(['d', 'b'], { to: 'first' })).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(place(['d', 'b'], { to: 'last' })).toEqual(['a', 'c', 'e', 'b', 'd']);
  });

  it('puts the block right before or after an anchor', () => {
    expect(place(['e'], { before: 'b' })).toEqual(['a', 'e', 'b', 'c', 'd']);
    expect(place(['a', 'c'], { after: 'd' })).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('leaves the order alone for an anchor that is in the block or not in the order', () => {
    expect(place(['a'], { after: 'a' })).toEqual(ids);
    expect(place(['a'], { after: 'z' })).toEqual(ids);
  });
});
