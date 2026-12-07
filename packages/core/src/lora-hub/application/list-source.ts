import { createHash } from 'node:crypto';

import { makeCachedLoad, searchKey } from '../../hub/index.ts';

import type { RepoList, HubRepoRaw } from '../../hub/index.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type { Clock } from '../../system/index.ts';

/** One base model's repo list as the hub can show it right now. */
export type BaseList = RepoList<HubRepoRaw>;

/** The lists of the base models, cached for an hour and refreshed once at a time. */
export interface HubListSource {
  /**
   * The list for `base`: the cache while it is younger than the TTL, else a refresh (two callers share one). A
   * failure serves the cache (or nothing) with the failure, and no refresh is tried again before its `retryAt`.
   */
  load(base: string): Promise<BaseList>;
  /** The cached list for `base` without touching the network (empty when never fetched). */
  cached(base: string): Promise<readonly HubRepoRaw[]>;
  /** A wide search over the LoRAs of all of Hugging Face (§ the kit's `search`): cached for ten minutes per text, refreshed the same way as a base's list. */
  search(text: string): Promise<BaseList>;
  /**
   * Civitai's LoRAs of these base names (`query`: its own search), cached as a base's list is (an hour; ten minutes for a search); `undefined`
   * when the client has no Civitai in it.
   */
  civitai(bases: readonly string[], query?: string): Promise<BaseList> | undefined;
}

/** The cache key of a Civitai list: a hash of its base names and its query, so no name or text reaches a file name. */
function civitaiKey(bases: readonly string[], query: string | undefined): string {
  const text = JSON.stringify([[...bases].sort(), query?.toLowerCase() ?? null]);
  return `civitai__${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
}

/** What `makeHubListSource` needs. */
export interface HubListSourceDeps {
  client: HubClient;
  cache: LoraHubCache;
  clock: Clock;
  /** How long a fetched list is fresh; one hour by default. */
  ttlMs?: number;
  /** How long a search is fresh; ten minutes by default. */
  searchTtlMs?: number;
  /** The pause after a failed refresh that gave no time of its own; a minute by default. */
  retryMs?: number;
}

/** Builds the list source over its ports. */
export function makeHubListSource(deps: HubListSourceDeps): HubListSource {
  const { client, cache } = deps;
  const ttlMs = deps.ttlMs ?? 3_600_000;
  const searchTtl = deps.searchTtlMs ?? 600_000;
  const load = makeCachedLoad(deps);

  return {
    load: (base) => load(base, ttlMs, async () => (await client.listAdapters(base)).repos),
    cached: async (base) => (await cache.list(base))?.data ?? [],
    search: (text) =>
      load(searchKey(text), searchTtl, async () => (await client.search(text)).repos),
    civitai: (bases, query) =>
      client.listCivitai === undefined
        ? undefined
        : load(
            civitaiKey(bases, query),
            query === undefined ? ttlMs : searchTtl,
            async () =>
              (await client.listCivitai?.({ bases, ...(query === undefined ? {} : { query }) }))
                ?.repos ?? [],
          ),
  };
}
