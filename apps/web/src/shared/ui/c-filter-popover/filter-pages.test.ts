import { describe, expect, it } from 'vitest';

import { FILTER_PAGE, grownTo, pageOf } from './filter-pages.ts';

const rows = Array.from({ length: 80 }, (_, i) => i);

describe('the filter list’s pages', () => {
  it('draws the first rows and counts what waits behind them', () => {
    const first = pageOf(rows, FILTER_PAGE);
    expect(first.shown).toHaveLength(FILTER_PAGE);
    expect(first.shown[0]).toBe(0);
    expect(first.hidden).toBe(50);
    expect(pageOf(rows.slice(0, 5), FILTER_PAGE)).toEqual({ shown: [0, 1, 2, 3, 4], hidden: 0 });
  });

  it('grows a page at a time, until all are in', () => {
    let drawn = FILTER_PAGE;
    drawn = grownTo(drawn, rows.length, 'page');
    expect(pageOf(rows, drawn).hidden).toBe(20);
    drawn = grownTo(drawn, rows.length, 'page');
    expect(pageOf(rows, drawn)).toMatchObject({ hidden: 0 });
    expect(pageOf(rows, drawn).shown).toHaveLength(80);
  });

  it('draws everything at once for End, and never shrinks', () => {
    expect(grownTo(FILTER_PAGE, rows.length, 'all')).toBe(80);
    expect(grownTo(120, rows.length, 'all')).toBe(120);
  });
});
