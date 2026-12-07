import { makeCachedLoad, mapLimit, reasonOf, searchKey } from '../../hub/index.ts';
import { FAMILY_RELATIONS, isLoraRepo, relationTag } from '../domain/hub-repo.ts';

import type { DiffusionHubCache, DiffusionHubClient } from './hub-ports.ts';
import type { HubRepoRaw, RepoList } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';

/** The cache key of the studio's own list. */
export const CATALOG_KEY = 'catalog';

/** The most downloaded text-to-image repos the studio's list asks for, and how many of each family's finetunes and quantizations. */
const WIDE_WINDOW = 500;
const FAMILY_WINDOW = 100;

/** The most repos a wide search keeps, and the most the studio's list holds (the most downloaded of every list merged). */
const SEARCH_WINDOW = 200;
const CATALOG_REPOS = 1_500;

/** How many list calls (the wide window, then each family's lists) run at once. */
const LIST_CONCURRENCY = 3;

/** The repo list as the hub can show it right now. */
export type HubList = RepoList<HubRepoRaw>;

/** The studio's list and the wide search over Hugging Face's image models, cached and refreshed once at a time. */
export interface DiffusionListSource {
  /** The most downloaded text-to-image repos and the finetunes and quantizations of every family's base: the cache while it is younger than an hour, else a refresh. */
  catalog(): Promise<HubList>;
  /** A wide search over all text-to-image repos of Hugging Face: cached for ten minutes per query. */
  search(query: string): Promise<HubList>;
}

/** What `makeDiffusionListSource` needs. */
export interface DiffusionListSourceDeps {
  client: Pick<DiffusionHubClient, 'listModels'>;
  cache: Pick<DiffusionHubCache, 'list' | 'putList'>;
  clock: Clock;
  /** The Hugging Face repos the model tree of the families hangs on, read at each refresh (the index's entries and the corrections). */
  bases: () => readonly string[];
  /** How long the catalog is fresh; one hour by default. */
  catalogTtlMs?: number;
  /** How long a search is fresh; ten minutes by default. */
  searchTtlMs?: number;
  /** The pause after a failed refresh that gave no time of its own; a minute by default. */
  retryMs?: number;
}

/** The repos of several answers that are no LoRA, the first listing of a repo winning, most downloaded first. */
function mergedRepos(
  answers: readonly (readonly HubRepoRaw[])[],
  keep = Number.POSITIVE_INFINITY,
): HubRepoRaw[] {
  // a repo listed twice keeps its first listing: a Map built from the answers in reverse order ends with the first of each id
  const first = new Map(
    answers
      .flat()
      .toReversed()
      .map((repo) => [repo.id.toLowerCase(), repo] as const),
  );
  return [...first.values()]
    .filter((repo) => !isLoraRepo(repo))
    .toSorted((a, b) => b.downloads - a.downloads || a.id.localeCompare(b.id))
    .slice(0, keep);
}

/**
 * Builds the list source. The catalog asks the model API for the window of the most downloaded text-to-image repos and for the finetunes and
 * quantizations of each family's base (the list of a base that Hugging Face does not know is skipped; a network or rate-limit answer stops
 * the refresh and serves the older list); a wide search asks for the text alone.
 */
export function makeDiffusionListSource(deps: DiffusionListSourceDeps): DiffusionListSource {
  const { client } = deps;
  const catalogTtl = deps.catalogTtlMs ?? 3_600_000;
  const searchTtl = deps.searchTtlMs ?? 600_000;
  const load = makeCachedLoad(deps);

  const familyList = async (filter: string): Promise<HubRepoRaw[]> => {
    try {
      return (await client.listModels({ filter, limit: FAMILY_WINDOW })).repos;
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === 'offline' || reason === 'rate-limited') {
        throw error;
      }
      return []; // a base Hugging Face does not list (a 404, a refused tag) has no finetunes to show: the other lists stand
    }
  };

  const fetchCatalog = async (): Promise<HubRepoRaw[]> => {
    const wide = (await client.listModels({ filter: 'text-to-image', limit: WIDE_WINDOW })).repos;
    const filters = deps
      .bases()
      .flatMap((base) => FAMILY_RELATIONS.map((relation) => relationTag(relation, base)));
    const families = await mapLimit(filters, LIST_CONCURRENCY, familyList);
    return mergedRepos([wide, ...families], CATALOG_REPOS);
  };

  return {
    catalog: () => load(CATALOG_KEY, catalogTtl, fetchCatalog),
    search: (query) =>
      load(searchKey(query), searchTtl, async () =>
        mergedRepos([
          (
            await client.listModels({
              filter: 'text-to-image',
              search: query,
              limit: SEARCH_WINDOW,
            })
          ).repos,
        ]),
      ),
  };
}
