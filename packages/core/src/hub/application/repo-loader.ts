import { conflictRefusal } from '../../system/index.ts';
import { detailIsCurrent } from '../domain/files.ts';
import { markdownDoc, repoDocBase } from '../domain/readme.ts';
import { writeCacheQuietly } from './cache-write.ts';
import { failureOf, fetchStateOf, reasonOf } from './failure.ts';
import { once } from './pool.ts';

import type { Cached, CachedRepo, HubCache, HubRepoClient } from './ports.ts';
import type { HubRepoRaw } from '../domain/types.ts';
import type { Clock } from '../../system/index.ts';
import type { Doc, HubFetchState } from '@onart/contracts';

/** A repo's detail with how fresh it is. */
export interface HubLoadedRepo<R extends HubRepoRaw> {
  readonly record: Cached<CachedRepo<R>>;
  readonly fetch: HubFetchState;
  /** True when this call fetched the record from Hugging Face (it is new data), false when the cache served it. */
  readonly fetched: boolean;
}

/** The file whose header is wanted. */
export interface HeaderTarget {
  readonly id: string;
  readonly revision: string;
  readonly path: string;
  readonly sha256: string;
}

/** Repo details and descriptions: each fetched once and cached, never twice at the same moment. */
export interface HubRepoDetails<R extends HubRepoRaw> {
  /**
   * The detail of `listed`: the cached one while it is current (the list's commit, else under 24 h old), else a
   * fetch. A failed fetch serves the older detail with its failure.
   * @throws {AppError} `CONFLICT` (`details.reason`: `offline` | `rate-limited` | `gated`) when nothing is cached,
   * and the client's own error for another failure.
   */
  load(id: string, listed: Pick<HubRepoRaw, 'sha'>): Promise<HubLoadedRepo<R>>;
  /**
   * The record with the description of its commit added (fetched once per key, see {@link DescriptionRule}); unchanged
   * when it cannot be had.
   */
  withReadme(id: string, record: Cached<CachedRepo<R>>): Promise<Cached<CachedRepo<R>>>;
}

/** File headers: each read once and cached by the file's sha256, never twice at the same moment. */
export interface HubHeaderReader<H> {
  /** The cached header of a file, or `undefined`. */
  cachedHeader(sha256: string): Promise<H | undefined>;
  /**
   * The header of a file: cached, else read from Hugging Face and cached. A header the rule calls unreadable is cached as such.
   * @throws {AppError} the client's error when the network, the rate limit or the server stops the read (nothing cached).
   */
  header(input: HeaderTarget): Promise<H>;
}

/** Details and headers together: what a catalog that reads file headers (LoRA, LLM) loads with. */
export type HubRepoLoader<R extends HubRepoRaw, H> = HubRepoDetails<R> & HubHeaderReader<H>;

/** How a catalog reads the header of a file: LoRA's safetensors JSON, LLM's GGUF metadata by Range. */
export interface HeaderRule<H> {
  /** Reads and parses the header; throws the client's error when the network, the rate limit or the server stops it. */
  read(
    input: { id: string; revision: string; path: string },
    signal: AbortSignal | undefined,
  ): Promise<H>;
  /** What a header the client calls `too-large` or `format` is cached as, so it is not asked again. */
  unreadable(reason: 'too-large' | 'format'): H;
}

/** Where a repo's description comes from: READMEs tried in order (the last one is the repo's own), and the key they are cached under. */
export interface Description {
  /** The key the cached description is valid for (the commit, and anything else the choice of README depends on). */
  readonly key: string;
  /** The READMEs to try: the first with text wins; the last one's answer is final, even an empty one. */
  readonly sources: readonly { readonly repo: string; readonly revision: string }[];
}

/** A catalog's choice of description for a repo; `undefined` while the repo has no commit. */
export type DescriptionRule<R extends HubRepoRaw> = (
  repo: R,
  id: string,
) => Description | undefined;

/** What `makeHubRepoDetails` needs. */
export interface HubRepoDetailsDeps<R extends HubRepoRaw> {
  client: Pick<HubRepoClient<R>, 'repo' | 'readme'>;
  cache: Pick<HubCache<R>, 'repo' | 'putRepo'>;
  clock: Clock;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal | undefined;
  /** The retry time given to a failure that names none; a minute by default. */
  retryMs?: number | undefined;
  description: DescriptionRule<R>;
}

/** What `makeHubHeaderReader` needs. */
export interface HubHeaderReaderDeps<H> {
  cache: Pick<HubCache<HubRepoRaw, H>, 'header' | 'putHeader'>;
  clock: Clock;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal | undefined;
  header: HeaderRule<H>;
}

/** What `makeHubRepoLoader` needs: both of the above, over one client, cache and clock. */
export type HubRepoLoaderDeps<R extends HubRepoRaw, H> = HubRepoDetailsDeps<R> &
  HubHeaderReaderDeps<H> & { cache: HubCache<R, H> };

/** The failure of a detail fetch as the API reports it: `CONFLICT` for the reasons a caller can act on. */
function conflictOf(error: unknown, id: string, now: number): unknown {
  const reason = reasonOf(error);
  if (reason === 'offline' || reason === 'rate-limited' || reason === 'gated') {
    const { retryAt } = failureOf(error, now, 0);
    return conflictRefusal(reason, `Hugging Face is not available for ${id}: ${reason}`, {
      repo: id,
      ...(reason === 'rate-limited' ? { retryAt: new Date(retryAt).toISOString() } : {}),
    });
  }
  return error;
}

/** The repo call, cached; the description of the same key stays in the record. */
async function fetchRepo<R extends HubRepoRaw>(
  deps: HubRepoDetailsDeps<R>,
  id: string,
): Promise<Cached<CachedRepo<R>>> {
  const raw = await deps.client.repo(id, deps.signal);
  const readme = (await deps.cache.repo(id))?.data.readme;
  const key = deps.description(raw, id)?.key;
  const record: Cached<CachedRepo<R>> = {
    at: deps.clock.now().getTime(),
    data: { repo: raw, ...(readme !== undefined && readme.revision === key ? { readme } : {}) },
  };
  await writeCacheQuietly(() => deps.cache.putRepo(id, record));
  return record;
}

/** A file's header read by the catalog's rule and cached; one the client calls `too-large` or `format` is cached as unreadable. */
async function fetchHeader<H>(deps: HubHeaderReaderDeps<H>, input: HeaderTarget): Promise<H> {
  let header: H;
  try {
    header = await deps.header.read(input, deps.signal);
  } catch (error) {
    const reason = reasonOf(error);
    if (reason !== 'too-large' && reason !== 'format') {
      throw error;
    }
    header = deps.header.unreadable(reason);
  }
  await writeCacheQuietly(() =>
    deps.cache.putHeader(input.sha256, { at: deps.clock.now().getTime(), data: header }),
  );
  return header;
}

/**
 * The README of `repo` at `revision` as a capped document: `null` when the repo has none, `undefined` when the
 * call failed (the next call tries again).
 */
async function readmeOf<R extends HubRepoRaw>(
  deps: HubRepoDetailsDeps<R>,
  source: { repo: string; revision: string },
): Promise<Doc | null | undefined> {
  try {
    const markdown = await deps.client.readme(source.repo, source.revision, deps.signal);
    return markdown === null
      ? null
      : markdownDoc(markdown, repoDocBase(source.repo, source.revision));
  } catch {
    // The README is an extra: a failed call leaves the card without it and the next call tries again.
    return undefined;
  }
}

/** The first of `sources` with a description; the last one's answer (even none) when no earlier one has any. */
async function descriptionDoc<R extends HubRepoRaw>(
  deps: HubRepoDetailsDeps<R>,
  sources: Description['sources'],
): Promise<Doc | null | undefined> {
  for (const [index, source] of sources.entries()) {
    const doc = await readmeOf(deps, source);
    if (index === sources.length - 1 || (doc !== null && doc !== undefined && doc.length > 0)) {
      return doc;
    }
  }
  return undefined;
}

/** Builds the detail loader over its ports and the catalog's description rule. */
export function makeHubRepoDetails<R extends HubRepoRaw>(
  deps: HubRepoDetailsDeps<R>,
): HubRepoDetails<R> {
  const { cache, clock } = deps;
  const retryMs = deps.retryMs ?? 60_000;
  const repoRuns = new Map<string, Promise<Cached<CachedRepo<R>>>>();

  return {
    load: async (id, listed) => {
      const cached = await cache.repo(id);
      const now = clock.now().getTime();
      if (
        cached !== undefined &&
        detailIsCurrent({ detail: cached.data.repo, fetchedAt: cached.at, listed, now })
      ) {
        return { record: cached, fetch: fetchStateOf(cached.at), fetched: false };
      }
      try {
        const record = await once(repoRuns, id, () => fetchRepo(deps, id));
        return { record, fetch: fetchStateOf(record.at), fetched: true };
      } catch (error) {
        if (cached === undefined) {
          throw conflictOf(error, id, now);
        }
        return {
          record: cached,
          fetch: fetchStateOf(cached.at, failureOf(error, now, retryMs)),
          fetched: false,
        };
      }
    },
    withReadme: async (id, record) => {
      const description = deps.description(record.data.repo, id);
      if (description === undefined || record.data.readme?.revision === description.key) {
        return record;
      }
      const doc = await descriptionDoc(deps, description.sources);
      if (doc === undefined) {
        return record;
      }
      const next: Cached<CachedRepo<R>> = {
        at: record.at,
        data: { ...record.data, readme: { revision: description.key, doc: doc ?? [] } },
      };
      await writeCacheQuietly(() => cache.putRepo(id, next));
      return next;
    },
  };
}

/** Builds the header reader over its cache and the catalog's header rule. */
function makeHubHeaderReader<H>(deps: HubHeaderReaderDeps<H>): HubHeaderReader<H> {
  const { cache } = deps;
  const headerRuns = new Map<string, Promise<H>>();

  return {
    cachedHeader: async (sha256) => (await cache.header(sha256))?.data,
    header: async (input) => {
      const cached = await cache.header(input.sha256);
      return cached === undefined
        ? once(headerRuns, input.sha256, () => fetchHeader(deps, input))
        : cached.data;
    },
  };
}

/** Builds the loader of a catalog that reads file headers: the details and the header reader over the same ports. */
export function makeHubRepoLoader<R extends HubRepoRaw, H>(
  deps: HubRepoLoaderDeps<R, H>,
): HubRepoLoader<R, H> {
  return { ...makeHubRepoDetails(deps), ...makeHubHeaderReader(deps) };
}

/** The description most catalogs use: the repo's own README at its commit, cached under the commit. */
export const readmeAtCommit: DescriptionRule<HubRepoRaw> = (repo, id) =>
  repo.sha === undefined
    ? undefined
    : { key: repo.sha, sources: [{ repo: id, revision: repo.sha }] };
