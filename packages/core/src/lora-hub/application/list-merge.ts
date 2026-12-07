import { CIVITAI_OWNER } from '@onart/contracts';

import { fetchStateOf } from '../../hub/index.ts';
import { safetensorsCount } from '../domain/files.ts';

import type { BaseList } from './list-source.ts';
import type { HubFailure, HubRepoRaw } from '../../hub/index.ts';
import type { HubFetchState } from '@onart/contracts';

// How the lists of one model's bases, and Civitai's, become the rows of one list. Pure.

/** A Hugging Face repo whose owner is `civitai` in any case (the namespace is the studio's alone, whatever the name after it). */
const ofCivitaiOwner = (id: string): boolean =>
  id.slice(0, id.indexOf('/')).toLowerCase() === CIVITAI_OWNER;

/** The freshness of all bases together: the worst state, the oldest data, the latest retry. */
export function mergedFetch(lists: readonly BaseList[]): HubFetchState {
  const failures = lists.flatMap((list) => (list.failure === undefined ? [] : [list.failure]));
  const times = lists.flatMap((list) => (list.fetchedAt === undefined ? [] : [list.fetchedAt]));
  const fetchedAt = times.length === 0 ? undefined : Math.min(...times);
  const rank: Record<HubFailure['reason'], number> = { failed: 0, offline: 1, 'rate-limited': 2 };
  const worst = failures.reduce<HubFailure | undefined>(
    (best, one) => (best === undefined || rank[one.reason] > rank[best.reason] ? one : best),
    undefined,
  );
  const retryAt =
    failures.length === 0 ? undefined : Math.max(...failures.map((one) => one.retryAt));
  return fetchStateOf(
    fetchedAt,
    worst === undefined || retryAt === undefined ? undefined : { reason: worst.reason, retryAt },
  );
}

/**
 * The repos of all bases, the first listing of a repo winning (and giving its `base`), without ones with no `.safetensors` (a gated repo
 * stays: it is listed, locked until a token is stored), then Civitai's models: a Hugging Face list never holds a repo of Civitai's namespace,
 * and a Civitai model's base is the first of its versions' that the family names.
 */
export function mergedRepos(
  lists: readonly BaseList[],
  bases: readonly string[],
  civitai: { list: BaseList | undefined; bases: readonly string[] },
): { repo: HubRepoRaw; base: string }[] {
  const seen = new Set<string>();
  const out: { repo: HubRepoRaw; base: string }[] = [];
  lists.forEach((list, at) => {
    for (const repo of list.repos) {
      if (!seen.has(repo.id) && !ofCivitaiOwner(repo.id)) {
        seen.add(repo.id);
        if (safetensorsCount(repo.siblings) > 0) {
          out.push({ repo, base: bases[at] ?? '' });
        }
      }
    }
  });
  const named = new Set(civitai.bases.map((base) => base.toLowerCase()));
  for (const repo of civitai.list?.repos ?? []) {
    const base = repo.siblings.find((file) => named.has(file.base?.toLowerCase() ?? ''))?.base;
    if (!seen.has(repo.id) && base !== undefined) {
      seen.add(repo.id);
      out.push({ repo, base });
    }
  }
  return out;
}
