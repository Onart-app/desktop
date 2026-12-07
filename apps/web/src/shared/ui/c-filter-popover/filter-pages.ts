/** How many values of a long field are drawn at first, and how many join each time its list nears the end (30 rows is three screens of the pane). */
export const FILTER_PAGE = 30;

/** What a long field's list draws: the first `drawn` rows of what the search left, and how many wait behind them. */
export interface FilterPage<Row> {
  readonly shown: readonly Row[];
  readonly hidden: number;
}

/** How much a list grows: the next page, or all that is left. */
export type FilterGrowth = 'page' | 'all';

/** The first `drawn` of `rows`, and the count left out. */
export function pageOf<Row>(rows: readonly Row[], drawn: number): FilterPage<Row> {
  const shown = rows.slice(0, Math.max(drawn, 0));
  return { shown, hidden: rows.length - shown.length };
}

/** The drawn count after the list grows by `growth` over `total` rows; it never shrinks. */
export function grownTo(drawn: number, total: number, growth: FilterGrowth): number {
  return growth === 'all' ? Math.max(drawn, total) : drawn + FILTER_PAGE;
}
