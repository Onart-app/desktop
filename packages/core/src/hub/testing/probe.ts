import { downloadableFiles } from '../domain/files.ts';
import { makeCachedLoad } from '../application/cached-load.ts';
import { makeHubFiller } from '../application/hub-filler.ts';
import { makeHubImage } from '../application/hub-image.ts';
import { makeHubRepoLoader, readmeAtCommit } from '../application/repo-loader.ts';
import { makeThumbIndex } from '../application/thumb-index.ts';
import { found, makeFakeRepoClient } from './calls.ts';
import {
  fakeCommit,
  fakeSibling,
  listedRepoOf,
  makeFakeImageResizer,
  makeFakeOwnerClient,
  makeHubTime,
  makeMemoryHubCache,
  makeMemoryHubImages,
  makeMemoryOwnerCache,
} from './fakes.ts';

import type { HubRepoRaw } from '../domain/types.ts';

/** What the probe's client knows. */
interface ProbeContent {
  /** The list call per key. */
  lists: Record<string, HubRepoRaw[]>;
  repos: Record<string, HubRepoRaw>;
  readmes: Record<string, string>;
  /** Header text per `<repo>:<path>`. */
  headers: Record<string, string>;
  /** Picture bytes per URL. */
  images: Record<string, Uint8Array>;
}

/** The probe's file extension: the one the filler reads headers of. */
const EXTENSION = '.bin';

/**
 * A catalog made only of the kit's parts, to test them without LoRA or LLM: a client with `repo`, `readme`, `header` and
 * `image` calls, repos with `.bin` files whose header is the text the client holds (a header of `too-large` or `format`
 * is cached as `unreadable:<reason>`), the description is the README at the commit, and a change is announced under `probe`.
 */
export function makeProbeHub(options: { retryMs?: number; headerCap?: number } = {}) {
  const content: ProbeContent = { lists: {}, repos: {}, readmes: {}, headers: {}, images: {} };
  const base = makeFakeRepoClient(content);
  const client = {
    ...base,
    content,
    list: (key: string, signal?: AbortSignal) =>
      base.run({ kind: 'list', label: `list:${key}`, signal }, () => ({
        repos: content.lists[key] ?? [],
      })),
    header: (id: string, _revision: string, path: string, signal?: AbortSignal) =>
      base.run({ kind: 'header', label: `header:${id}:${path}`, signal }, () =>
        found(content.headers[`${id}:${path}`], path),
      ),
    image: (url: string, signal?: AbortSignal) =>
      base.run({ kind: 'image', label: `image:${url}`, signal }, () =>
        found(content.images[url], url),
      ),
  };
  const time = makeHubTime('2026-10-25T10:00:00.000Z');
  const cache = makeMemoryHubCache<HubRepoRaw, string>();
  const images = makeMemoryHubImages();
  const index = makeThumbIndex();
  const changed: string[] = [];
  const loaderDeps = {
    client,
    cache,
    clock: time.clock,
    retryMs: options.retryMs,
    header: {
      read: (input: { id: string; revision: string; path: string }, signal?: AbortSignal) =>
        client.header(input.id, input.revision, input.path, signal),
      unreadable: (reason: string) => `unreadable:${reason}`,
    },
    description: readmeAtCommit,
  };
  const resizer = makeFakeImageResizer(images);
  const load = makeCachedLoad({ cache, clock: time.clock, retryMs: options.retryMs });
  return {
    ...time,
    /** The list under `key` through the cache, the back-off and the one-refresh rule. */
    loadList: (key: string, ttlMs = 3_600_000) =>
      load(key, ttlMs, async () => (await client.list(key)).repos),
    client,
    cache,
    images,
    index,
    resizer,
    changed,
    loader: makeHubRepoLoader(loaderDeps),
    filler: makeHubFiller<'probe', HubRepoRaw, string>({
      client,
      clock: time.clock,
      timers: time.timers,
      onChanged: (key) => changed.push(key),
      loader: (signal) => makeHubRepoLoader({ ...loaderDeps, signal }),
      headerFiles: (record) =>
        downloadableFiles(record.repo.siblings, EXTENSION).slice(0, options.headerCap ?? 12),
      offlineMs: options.retryMs,
    }),
    image: makeHubImage({
      client: { ...client, ...makeFakeOwnerClient() },
      images,
      resizer,
      index,
      ownerCache: makeMemoryOwnerCache(),
      clock: time.clock,
    }),
    /** Serves a repo: its list entry (returned) and its repo answer with the files' sizes, hashes and headers. */
    seed: (id: string, paths: readonly string[] = ['a.bin']): HubRepoRaw => {
      const siblings = paths.map((path) => fakeSibling(id, path));
      content.repos[id] = listedRepoOf(id, { sha: fakeCommit(id), siblings });
      for (const path of paths) {
        content.headers[`${id}:${path}`] = `header of ${path}`;
      }
      return listedRepoOf(id, { siblings: paths.map((path) => ({ path })) });
    },
  };
}
