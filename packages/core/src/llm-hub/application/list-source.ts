import { makeCachedLoad, mapLimit, reasonOf, searchKey } from '../../hub/index.ts';
import {
  ALLOWED_AUTHORS,
  CATALOG_WINDOW,
  CURATED_REPOS,
  isUsableRepo,
  orderRepos,
} from '../domain/catalog.ts';

import type { LlmHubCache, LlmHubClient, LlmRepoRaw } from './ports.ts';
import type { RepoList } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';

/** The cache key of the studio's own list. */
const CATALOG_KEY = 'catalog';

/** How many list calls (the wide window, then each trusted author) run at once. */
const AUTHOR_CONCURRENCY = 3;

/** The repos remembered from wide searches, so a card opened from a search result is found again. */
const SEARCH_MEMORY = 400;

/** The repo list as the hub can show it right now. */
export type LlmList = RepoList<LlmRepoRaw>;

/** The studio's list and the wide search, cached and refreshed once at a time. */
export interface LlmListSource {
  /** The shortlist, the trusted authors' repos and the most downloaded GGUF repos of Hugging Face: the cache while it is younger than an hour, else a refresh. */
  catalog(): Promise<LlmList>;
  /** A wide search over all of Hugging Face: cached for ten minutes per query. */
  search(query: string): Promise<LlmList>;
  /**
   * A repo the catalog or a recent search listed, or one whose card was opened before (its detail is still cached, so a restart loses
   * no card), without touching the network; `undefined` when none did.
   */
  find(id: string): Promise<LlmRepoRaw | undefined>;
}

/** What `makeLlmListSource` needs. */
export interface LlmListSourceDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  /** How long the catalog is fresh; one hour by default. */
  catalogTtlMs?: number;
  /** How long a search is fresh; ten minutes by default. */
  searchTtlMs?: number;
  /** The pause after a failed refresh that gave no time of its own; a minute by default. */
  retryMs?: number;
}

/** The usable repos of several answers, the first listing of a repo winning, in the catalog's order. */
function mergedRepos(answers: readonly (readonly LlmRepoRaw[])[]): LlmRepoRaw[] {
  const seen = new Set<string>();
  const out: LlmRepoRaw[] = [];
  for (const repo of answers.flat()) {
    const key = repo.id.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      if (isUsableRepo(repo)) {
        out.push(repo);
      }
    }
  }
  return orderRepos(out);
}

/** The shortlist's repos the authors' lists did not carry, each fetched by id; a repo that is gone is skipped (a gated one is kept: it is listed, locked until a token is stored). */
async function missingCurated(
  client: LlmHubClient,
  have: readonly LlmRepoRaw[],
): Promise<LlmRepoRaw[]> {
  const ids = new Set(have.map((repo) => repo.id.toLowerCase()));
  const wanted = CURATED_REPOS.filter((one) => !ids.has(one.repo.toLowerCase()));
  const fetched = await mapLimit(wanted, AUTHOR_CONCURRENCY, async (one) => {
    try {
      return await client.repo(one.repo);
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === 'offline' || reason === 'rate-limited') {
        throw error;
      }
      return undefined;
    }
  });
  return fetched.filter((repo): repo is LlmRepoRaw => repo !== undefined);
}

/**
 * Builds the list source. The catalog asks the model API for the window of the most downloaded GGUF repos and once per
 * trusted author, then fetches the shortlist's repos the answers lack; a wide search asks for the query alone.
 */
export function makeLlmListSource(deps: LlmListSourceDeps): LlmListSource {
  const { client, cache } = deps;
  const catalogTtl = deps.catalogTtlMs ?? 3_600_000;
  const searchTtl = deps.searchTtlMs ?? 600_000;
  const load = makeCachedLoad(deps);
  let catalogKnown = new Map<string, LlmRepoRaw>();
  const searchKnown = new Map<string, LlmRepoRaw>();

  const keepCatalog = (repos: readonly LlmRepoRaw[]): void => {
    catalogKnown = new Map(repos.map((repo) => [repo.id.toLowerCase(), repo]));
  };
  const keepSearch = (repos: readonly LlmRepoRaw[]): void => {
    for (const repo of repos) {
      searchKnown.delete(repo.id.toLowerCase());
      searchKnown.set(repo.id.toLowerCase(), repo);
    }
    for (const key of [...searchKnown.keys()].slice(
      0,
      Math.max(0, searchKnown.size - SEARCH_MEMORY),
    )) {
      searchKnown.delete(key);
    }
  };

  const fetchCatalog = async (): Promise<LlmRepoRaw[]> => {
    const queries = [{ limit: CATALOG_WINDOW }, ...ALLOWED_AUTHORS.map((author) => ({ author }))];
    const answers = await mapLimit(queries, AUTHOR_CONCURRENCY, async (query) => {
      const { repos } = await client.listGguf(query);
      return repos;
    });
    const listed = mergedRepos(answers);
    return mergedRepos([listed, await missingCurated(client, listed)]);
  };

  return {
    catalog: () => load(CATALOG_KEY, catalogTtl, fetchCatalog, keepCatalog),
    search: (query) =>
      load(
        searchKey(query),
        searchTtl,
        async () => mergedRepos([(await client.listGguf({ search: query })).repos]),
        keepSearch,
      ),
    find: async (id) => {
      const key = id.toLowerCase();
      return (
        catalogKnown.get(key) ??
        searchKnown.get(key) ??
        (await cache.list(CATALOG_KEY))?.data.find((repo) => repo.id.toLowerCase() === key) ??
        // a card opened in an earlier run, from a search too: the detail it left in the cache is the repo as the hub gave it
        (await cache.repo(id))?.data.repo
      );
    },
  };
}
