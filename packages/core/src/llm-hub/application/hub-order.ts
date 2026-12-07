// The order, the filters and the narrowing of the «LLM» list. It was the SPA's `hubRows`; the rules live here
// once, so the studio answers a page (cut by the hub kit's `pageOf`) and the SPA only draws it. It sits in `application/`, not `domain/`,
// because it reads the hub kit's shared fold helpers.

import { matchesNarrow, matchFilters, timeOf } from '../../hub/index.ts';
import { llmText } from '../domain/facets.ts';
import { byNameThenSize } from '../domain/local-rows.ts';

import type { FacetField } from '../../hub/index.ts';
import type { Filters, LlmHubRepo, LlmHubSort } from '@onart/contracts';

const SORT_KEY: Readonly<Record<Exclude<LlmHubSort, 'recommended'>, (repo: LlmHubRepo) => number>> =
  {
    popular: (repo) => repo.downloads,
    liked: (repo) => repo.likes,
    new: (repo) => timeOf(repo.createdAt),
  };

/** The order of `recommended`: the curated repos in manifest order, then the rest by downloads. */
const byRecommended = (a: LlmHubRepo, b: LlmHubRepo): number =>
  (a.curated?.order ?? Number.POSITIVE_INFINITY) - (b.curated?.order ?? Number.POSITIVE_INFINITY) ||
  b.downloads - a.downloads;

/** What `arrangeRepos` arranges by. */
export interface HubArrangement {
  readonly sort: LlmHubSort;
  /** The chosen filters over `LLM_FIELDS`; `{}` reads every single field's default. */
  readonly filters: Filters;
  /** The text the repo id (author and name) must hold; empty narrows nothing. */
  readonly narrow: string;
}

/**
 * The rows the list shows: `items` kept by `filters` over `fields` (`matchFilters`: memory, maker, family, author, quant, size, context, vision,
 * licence; a repo whose fit is not known yet is not judged «не влізе»), narrowed by `narrow` (the hub kit's `matchesNarrow` against the
 * name, the author and the repo id) and sorted by `sort`, ties by repo id. Pure; the input is not changed.
 */
export function arrangeRepos(
  items: readonly LlmHubRepo[],
  { sort, filters, narrow }: HubArrangement,
  fields: readonly FacetField<LlmHubRepo>[],
): LlmHubRepo[] {
  const order =
    sort === 'recommended'
      ? byRecommended
      : (a: LlmHubRepo, b: LlmHubRepo) => SORT_KEY[sort](b) - SORT_KEY[sort](a);
  return items
    .filter((repo) => matchFilters(repo, filters, fields) && matchesNarrow(llmText(repo), narrow))
    .toSorted((a, b) => withOwnLast(a, b, order) || a.repo.localeCompare(b.repo));
}

/** `order` of two repos, with the files of his own after every repo whatever the sort, and among themselves by name then size. */
function withOwnLast(
  a: LlmHubRepo,
  b: LlmHubRepo,
  order: (a: LlmHubRepo, b: LlmHubRepo) => number,
): number {
  if (a.local === undefined || b.local === undefined) {
    return Number(a.local !== undefined) - Number(b.local !== undefined) || order(a, b);
  }
  return byNameThenSize(a.local, b.local);
}
