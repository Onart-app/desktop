import { createHash } from 'node:crypto';

import { writeCacheQuietly } from './cache-write.ts';
import { failureOf } from './failure.ts';
import { once } from './pool.ts';

import type { HubFailure } from './failure.ts';
import type { ListCache } from './ports.ts';
import type { Clock } from '../../system/index.ts';

/** A repo list as the hub can show it right now. */
export interface RepoList<R> {
  readonly repos: readonly R[];
  /** Epoch ms of the data in `repos`; absent when there is none. */
  readonly fetchedAt?: number;
  /** Why the data is not fresh; absent when it is. */
  readonly failure?: HubFailure;
}

/** Loads a list through the cache, the back-off and the one-refresh-at-a-time rule. */
export type CachedLoad<R> = (
  key: string,
  ttlMs: number,
  fetchRepos: () => Promise<R[]>,
  /** Told every list that is served, so a source can find a repo again by id. */
  keep?: (repos: readonly R[]) => void,
) => Promise<RepoList<R>>;

/** The cache key of a wide search: a hash of the lower-cased query, so no query text reaches a file name. */
export function searchKey(query: string): string {
  return `search__${createHash('sha256').update(query.toLowerCase()).digest('hex').slice(0, 16)}`;
}

/** What `makeCachedLoad` needs. */
export interface CachedLoadDeps<R> {
  cache: ListCache<R>;
  clock: Clock;
  /** The pause after a failed refresh that gave no time of its own; a minute by default. */
  retryMs?: number | undefined;
}

/**
 * The part of every catalog's list source that does not depend on what it lists: the cache while it is younger than
 * `ttl`, else a refresh. A refresh that fails serves the older cache with the failure and is not tried again before its
 * `retryAt` (the hub kit's rules); two callers of one key share one refresh.
 */
export function makeCachedLoad<R>(deps: CachedLoadDeps<R>): CachedLoad<R> {
  const { cache, clock } = deps;
  const retryMs = deps.retryMs ?? 60_000;
  const backoff = new Map<string, HubFailure>();
  const inflight = new Map<string, Promise<RepoList<R>>>();

  const refresh: CachedLoad<R> = async (key, ttl, fetchRepos, keep = () => undefined) => {
    const stale = await cache.list(key);
    const now = clock.now().getTime();
    if (stale !== undefined && now - stale.at < ttl) {
      keep(stale.data);
      return { repos: stale.data, fetchedAt: stale.at };
    }
    const shown: RepoList<R> = {
      repos: stale?.data ?? [],
      ...(stale === undefined ? {} : { fetchedAt: stale.at }),
    };
    keep(shown.repos);
    const waiting = backoff.get(key);
    if (waiting !== undefined && now < waiting.retryAt) {
      return { ...shown, failure: waiting };
    }
    try {
      const repos = await fetchRepos();
      await writeCacheQuietly(() => cache.putList(key, { at: now, data: repos }));
      backoff.delete(key);
      keep(repos);
      return { repos, fetchedAt: now };
    } catch (error) {
      const failure = failureOf(error, now, retryMs);
      backoff.set(key, failure);
      return { ...shown, failure };
    }
  };

  return (key, ttl, fetchRepos, keep) =>
    once(inflight, key, () => refresh(key, ttl, fetchRepos, keep));
}
