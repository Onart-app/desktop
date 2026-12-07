/** How many frames one `frames.list` call asks for when it only counts: the contract's page limit. */
export const COUNT_LIMIT = 500;

/**
 * The count shown beside a project, from one page of `frames.list`: the number of frames, with a
 * «+» when more pages follow; null while the page is not there yet.
 */
export function countLabel(
  page: { items: readonly unknown[]; nextCursor: string | null } | undefined,
): string | null {
  if (page === undefined) {
    return null;
  }
  return `${String(page.items.length)}${page.nextCursor === null ? '' : '+'}`;
}

/**
 * The count of a project's frames without a vote: its `total` of active frames less the pages of its liked and disliked ones. Null
 * while one of them is on its way, and when a page is cut (more votes than a page holds), since the difference is not known then.
 */
export function unvotedLabel(
  total: number | undefined,
  liked: { items: readonly unknown[]; nextCursor: string | null } | undefined,
  disliked: { items: readonly unknown[]; nextCursor: string | null } | undefined,
): string | null {
  if (
    total === undefined ||
    liked === undefined ||
    disliked === undefined ||
    liked.nextCursor !== null ||
    disliked.nextCursor !== null
  ) {
    return null;
  }
  return String(Math.max(0, total - liked.items.length - disliked.items.length));
}
