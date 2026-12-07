// The order, the filters and the narrowing of the «LoRA» list. They were the SPA's `hubRows`; the rules live
// here once, so the studio answers a page (cut by `pageOf`) and the SPA only draws it.

import { matchesNarrow, matchFilters, timeOf } from '../../hub/index.ts';
import { loraText } from './facets.ts';

import type { FacetField } from '../../hub/index.ts';
import type { Filters, HubRepo, HubSort } from '@onart/contracts';

const SORT_KEY: Readonly<Record<HubSort, (repo: HubRepo) => number>> = {
  popular: (repo) => repo.downloads,
  liked: (repo) => repo.likes,
  new: (repo) => timeOf(repo.createdAt),
  updated: (repo) => timeOf(repo.lastModified),
};

/** A name as letters and digits only, lower case: «FLUX.2 Dev» and «FLUX.2-dev» are the same. */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Whether the repo's name (without its author) is the search text. */
const isExact = (repo: HubRepo, text: string | undefined): boolean =>
  text !== undefined && plain(repo.name) === plain(text);

/** What `arrangeLoras` arranges by. */
export interface LoraArrangement {
  readonly sort: HubSort;
  /** The chosen filters over `LORA_FIELDS`; `{}` reads every single field's default. */
  readonly filters: Filters;
  /** The text the repo id (author and name) must hold; empty narrows nothing. */
  readonly narrow: string;
  /** A wide search's text: the repo whose name is exactly it ranks first, whatever the sort. */
  readonly exact?: string;
}

/**
 * The rows the list shows: `items` kept by `filters` over `fields` (`matchFilters`: the 18+ select, the compatibility, author, base, licence,
 * trigger words), narrowed by `narrow` (the hub kit's `matchesNarrow` against the name, the author and the repo id) and sorted by `sort`, the
 * biggest and newest first, ties by repo id; with `exact` the repo named exactly so goes before them all. Pure; the input is not changed.
 */
export function arrangeLoras(
  items: readonly HubRepo[],
  { sort, filters, narrow, exact }: LoraArrangement,
  fields: readonly FacetField<HubRepo>[],
): HubRepo[] {
  const key = SORT_KEY[sort];
  return items
    .filter((repo) => matchFilters(repo, filters, fields) && matchesNarrow(loraText(repo), narrow))
    .toSorted(
      (a, b) =>
        Number(isExact(b, exact)) - Number(isExact(a, exact)) ||
        key(b) - key(a) ||
        a.repo.localeCompare(b.repo),
    );
}
