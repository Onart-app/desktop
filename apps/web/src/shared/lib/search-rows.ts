/** What {@link searchRows} decides for a list: whether the search stands above it, and which names stay in view. */
export interface RowsSearch {
  /** More rows than the limit are listed, so the search field stands above them. */
  search: boolean;
  /** Whether a row of this name stays: every row while no search stands, else those holding every typed word. */
  keep: (name: string) => boolean;
}

/**
 * The search of a long list of named rows as a pure function: it stands while more than `from` rows are listed, and then keeps the rows whose
 * name holds every typed word (any order, case ignored). A short list keeps every row whatever was typed.
 */
export function searchRows(count: number, from: number, query = ''): RowsSearch {
  const search = count > from;
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
  return {
    search,
    keep: (name) => {
      const text = name.toLowerCase();
      return !search || words.every((word) => text.includes(word));
    },
  };
}
