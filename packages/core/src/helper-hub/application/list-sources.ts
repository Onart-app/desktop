import { fetchStateOf, makeCachedLoad, mapLimit, reasonOf } from '../../hub/index.ts';
import {
  classedByScale,
  entriesOfBirefnet,
  entriesOfDecoderTree,
  entriesOfLightTae,
  entriesOfOpenModelDb,
  entriesOfSpandrelRepo,
} from '../domain/sources.ts';

import type { HelperCache, HelperHubClient, HelperWebClient } from './ports.ts';
import type { HelperEntry } from '../domain/entry.ts';
import type { HubFailure, RepoList } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';
import type { HubFetchState } from '@onart/contracts';

// Where each list comes from: a source at run time, refreshed by age, a bounded cache (one file per source), the last list
// kept when the source cannot be reached. A source that fails does not hide the others.

/** The sources' keys in the cache; the set is fixed, so the cache never grows. */
export const SOURCE_KEYS = ['openmodeldb', 'spandrel', 'birefnet', 'decoders'] as const;

/** The repos Hugging Face lists for the `spandrel` tag, at most. */
const SPANDREL_WINDOW = 300;
/** The repos `ZhengPeng7/BiRefNet*` lists, at most. */
const BIREFNET_WINDOW = 40;
/** How many repo and header calls run at once. */
const CALLS_AT_ONCE = 3;
const BIREFNET_FLAT_REPO = 'Comfy-Org/BiRefNet';
const BIREFNET_AUTHOR = 'ZhengPeng7';
const DECODER_REPOS = { github: 'madebyollin/taesd', hub: 'lightx2v/Autoencoders' } as const;

/** What the sources have now: every entry, and how fresh the lists behind them are. */
export interface SourceLists {
  readonly entries: readonly HelperEntry[];
  readonly fetch: HubFetchState;
  /** Set by `loadCached`: some source has no list yet or an older one than its time to live, so a refresh behind the answer is due. */
  readonly stale?: boolean;
}

/** The sources' lists. */
export interface HelperSources {
  /** The entries of every source (OpenModelDB, GitHub, Hugging Face), each list from the cache while it is younger than `ttlMs`, else refreshed. */
  load(): Promise<SourceLists>;
  /** The same entries from the cache as it is, however old, with no refresh and no network: what an answer that must not wait reads; `stale` says a refresh is due. */
  loadCached(): Promise<SourceLists>;
}

/** What `makeHelperSources` needs. */
export interface HelperSourcesDeps {
  hub: HelperHubClient;
  web: HelperWebClient;
  cache: HelperCache;
  clock: Clock;
  /** How long a list is fresh; one hour by default. */
  ttlMs?: number | undefined;
  /** The pause after a failed refresh that gave no time of its own. */
  retryMs?: number | undefined;
}

/** A file's header by what names its bytes for good (its sha256, else the repo, commit and path), so a refresh reads only new files. */
type HeaderMemo = Map<string, unknown>;

/** A file's header, or `undefined` for a gated repo's file while no token is stored: its row is listed unjudged, and the next refresh reads it again. */
async function headerOf(
  hub: HelperHubClient,
  file: { id: string; revision: string; path: string },
): Promise<unknown> {
  try {
    return await hub.header(file.id, file.revision, file.path);
  } catch (error) {
    if (reasonOf(error) === 'gated') {
      return undefined;
    }
    throw error;
  }
}

/**
 * The BiRefNet repos with each `.safetensors` judged by its header: the flat repo ComfyUI names, and `ZhengPeng7`'s. A header read
 * before is taken from `memo`, which keeps only the files this refresh saw.
 */
async function birefnetEntries(hub: HelperHubClient, memo: HeaderMemo): Promise<HelperEntry[]> {
  const seen = new Set<string>();
  const listed = await hub.listModels({
    author: BIREFNET_AUTHOR,
    search: 'BiRefNet',
    limit: BIREFNET_WINDOW,
  });
  const ids = [BIREFNET_FLAT_REPO, ...listed.repos.map((repo) => repo.id)];
  const entries = await mapLimit([...new Set(ids)], CALLS_AT_ONCE, async (id) => {
    const repo = await hub.repo(id);
    const weights = repo.siblings.filter((sibling) => sibling.path.endsWith('.safetensors'));
    const { sha: revision } = repo;
    const headers = new Map<string, unknown>();
    if (revision !== undefined) {
      for (const sibling of weights) {
        const key = sibling.sha256 ?? `${id}@${revision}/${sibling.path}`;
        seen.add(key);
        if (!memo.has(key)) {
          const header = await headerOf(hub, { id, revision, path: sibling.path });
          if (header !== undefined) {
            memo.set(key, header);
          }
        }
        headers.set(sibling.path, memo.get(key));
      }
    }
    return entriesOfBirefnet(repo, headers);
  });
  for (const key of memo.keys()) {
    if (!seen.has(key)) {
      memo.delete(key);
    }
  }
  return entries.flat();
}

/** The preview decoders: `madebyollin/taesd`'s tree on GitHub and the video decoders of `lightx2v/Autoencoders`. */
async function decoderEntries(hub: HelperHubClient, web: HelperWebClient): Promise<HelperEntry[]> {
  const [tree, light] = await Promise.all([
    web.githubTree(DECODER_REPOS.github),
    hub.repo(DECODER_REPOS.hub),
  ]);
  return [...entriesOfDecoderTree(tree), ...entriesOfLightTae(light)];
}

/** The worst failure of the lists (a rate limit before offline before another failure), or `undefined` when none failed. */
const worstFailure = (lists: readonly RepoList<HelperEntry>[]): HubFailure | undefined =>
  (['rate-limited', 'offline', 'failed'] as const)
    .map((reason) => lists.find((list) => list.failure?.reason === reason)?.failure)
    .find((failure) => failure !== undefined);

/**
 * The sources of the helper catalog: OpenModelDB's list (upscalers, and the ×1 models as restorers),Hugging Face's `spandrel` tag (upscalers), the BiRefNet repos
 * with their header rule (cut-outs), `madebyollin/taesd` and `lightx2v/Autoencoders` (preview decoders). Each is one cached list under
 * its own key, refreshed once at a time; a failed refresh serves the last list with the failure.
 */
export function makeHelperSources(deps: HelperSourcesDeps): HelperSources {
  const { hub, web } = deps;
  const ttl = deps.ttlMs ?? 3_600_000;
  const load = makeCachedLoad<HelperEntry>(deps);
  const headers: HeaderMemo = new Map();
  const fetchers: Record<(typeof SOURCE_KEYS)[number], () => Promise<HelperEntry[]>> = {
    openmodeldb: async () => entriesOfOpenModelDb(await web.openModelDb()),
    spandrel: async () =>
      (await hub.listModels({ filter: 'spandrel', limit: SPANDREL_WINDOW })).repos.flatMap(
        entriesOfSpandrelRepo,
      ),
    birefnet: () => birefnetEntries(hub, headers),
    decoders: () => decoderEntries(hub, web),
  };
  /** The entries and the freshness of `lists`, the worst failure kept. */
  const merged = (lists: readonly RepoList<HelperEntry>[]): SourceLists => {
    const failure = worstFailure(lists);
    const times = lists.flatMap((list) => (list.fetchedAt === undefined ? [] : [list.fetchedAt]));
    return {
      entries: lists.flatMap((list) => list.repos).map(classedByScale),
      fetch: fetchStateOf(times.length === 0 ? undefined : Math.min(...times), failure),
    };
  };
  return {
    load: async () =>
      merged(await Promise.all(SOURCE_KEYS.map((key) => load(key, ttl, fetchers[key])))),
    loadCached: async () => {
      const lists = await Promise.all(
        SOURCE_KEYS.map(async (key): Promise<RepoList<HelperEntry>> => {
          const cached = await deps.cache.list(key);
          return cached === undefined
            ? { repos: [] }
            : { repos: cached.data, fetchedAt: cached.at };
        }),
      );
      const now = deps.clock.now().getTime();
      return {
        ...merged(lists),
        stale: lists.some((list) => list.fetchedAt === undefined || now - list.fetchedAt >= ttl),
      };
    },
  };
}
