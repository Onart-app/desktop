import { describe, expect, it } from 'vitest';

import { hiddenCount } from './facets.ts';
import { pageOf } from './paging.ts';

const rows = ['Ink style', 'Ink pen', 'Paper'];

describe('hiddenCount', () => {
  it('counts the rows the filters keep out of those the narrowing text lets through', () => {
    expect(hiddenCount(rows, (row) => row, '', 2)).toBe(1);
    expect(hiddenCount(rows, (row) => row, 'ink', 1)).toBe(1);
    expect(hiddenCount(rows, (row) => row, 'ink', 2)).toBe(0);
  });

  it('rides on the page', () => {
    expect(pageOf(rows.slice(0, 2), undefined, 10, 1)).toMatchObject({ total: 2, hidden: 1 });
    expect(pageOf(rows, undefined, 10)).toMatchObject({ hidden: 0 });
  });
});
