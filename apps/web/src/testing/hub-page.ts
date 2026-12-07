import { fold } from '../shared/lib/index.ts';

/** What a hub list's page holds besides its rows (core's page shape, the same for every catalog). */
interface Cut<Row> {
  items: Row[];
  total: number;
  next: number | null;
  hidden: number;
}

/** The `limit` rows of `rows` from `cursor`, with how many there are in all and the cursor of the next page (null at the end). */
function pageOf<Row>(
  rows: readonly Row[],
  { cursor = 0, limit = 50 }: { cursor?: number | undefined; limit?: number | undefined },
  hidden: number,
): Cut<Row> {
  return {
    items: rows.slice(cursor, cursor + limit),
    total: rows.length,
    next: cursor + limit < rows.length ? cursor + limit : null,
    hidden,
  };
}

/**
 * What the fake studio answers to a hub list call for `source`: the rows `keep` leaves, narrowed by the typed text (against the name, the
 * author and the repo id), put in `order` (ties by repo id) and cut into the requested page. The fake holds only what the SPA's flows
 * assert — that a sort, a filter or a text changes the rows the user sees; core owns the rules and tests them (`lora-hub`, `llm-hub`),
 * so a catalog gives its `keep` and `order` and the narrowing and the paging are written once.
 */
export function hubPage<Row extends { repo: string; name: string; author: string }>(
  source: readonly Row[],
  input: { narrow?: string | undefined; cursor?: number | undefined; limit?: number | undefined },
  { keep, order }: { keep: (row: Row) => boolean; order: (a: Row, b: Row) => number },
): Cut<Row> {
  const needle = fold(input.narrow ?? '');
  const narrowed = source.filter(
    (row) => needle === '' || fold(`${row.name}${row.author}${row.repo}`).includes(needle),
  );
  const rows = narrowed
    .filter(keep)
    .toSorted((a, b) => order(a, b) || a.repo.localeCompare(b.repo));
  return pageOf(rows, input, narrowed.length - rows.length);
}

/** An ISO time as a number for an order; no time sorts last. */
export const timeOf = (iso: string | undefined): number =>
  iso === undefined ? 0 : Date.parse(iso);
