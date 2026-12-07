// The pieces every paged hub catalog shares: the text the narrowing compares, a timestamp as a sort key and the cut of a page.
// «LoRA» (`lora-hub/domain/hub-order.ts`) and «LLM» (`llm-hub/application/hub-order.ts`) arrange their rows with their own rules and cut them with `pageOf`.

/**
 * A text as the narrowing compares it: accents, spaces and punctuation dropped, lower case, so «GEMMA 4» finds
 * `gemma-4-E4B-it-GGUF`. Empty when the text holds no letter or digit (it then narrows nothing).
 */
export const foldText = (text: string): string =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** An ISO time as a number to sort by; a missing or broken one is 0, the oldest. */
export const timeOf = (iso: string | undefined): number => {
  const time = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isNaN(time) ? 0 : time;
};

/** One page cut from an arranged list. */
export interface HubPage<T> {
  readonly items: T[];
  /** Every row of the arranged list, over all pages. */
  readonly total: number;
  /** The cursor of the page after this one, or null when this page ends the list. */
  readonly next: number | null;
  /** How many rows the filters keep out of the list (the narrowing text aside); 0 when the caller does not count them. */
  readonly hidden: number;
}

/**
 * The repos the background filler is handed for a view: those of `fill` (the repos whose detail or header is missing, by repo
 * id) for the rows of the pages loaded so far, up to the page's `next` cursor (the whole list when it ends there).
 */
export const rowsToFill = <R>(
  arranged: readonly { readonly repo: string }[],
  next: number | null,
  fill: ReadonlyMap<string, R>,
): R[] => arranged.slice(0, next ?? arranged.length).flatMap((row) => fill.get(row.repo) ?? []);

/**
 * Cuts `limit` rows from `rows` starting at `cursor` (an offset into the arranged list; absent = 0). A cursor past the end is an empty
 * last page. The cursor is an offset, not a position after a repo: while the background fill changes a row's words it can move between
 * two calls, so a page may repeat a row of the page before or skip one until the pages are read again; the client dedupes by repo id.
 * `hidden` is carried onto the page as it is (see `hiddenCount`).
 */
export function pageOf<T>(
  rows: readonly T[],
  cursor: number | undefined,
  limit: number,
  hidden = 0,
): HubPage<T> {
  const from = cursor ?? 0;
  const to = from + limit;
  return {
    items: rows.slice(from, to),
    total: rows.length,
    next: to < rows.length ? to : null,
    hidden,
  };
}
