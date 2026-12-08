import { AppError } from '@onart/contracts';

import { makeFixedClock, makeManualTimers } from '../../system/testing/index.ts';

import type {
  Cached,
  CachedRepo,
  HubCache,
  HubDownloads,
  HubImages,
  HubImageType,
  HubOwnerClient,
  OwnerPictureCache,
  StoredOwners,
} from '../application/ports.ts';
import type { HubRepoRaw, HubSiblingRaw } from '../domain/types.ts';
import type { ImageResizer } from '../../frames/index.ts';

type ResizeRequest = Parameters<ImageResizer['toWebp']>[0];

/** A 64-hex sha256 made from a short seed, for fixtures. */
export const fakeSha = (seed: string): string =>
  Array.from(seed, (char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);

/** A 40-hex commit made from a short seed. */
export const fakeCommit = (seed: string): string => fakeSha(seed).slice(0, 40);

/** A downloadable sibling of repo `id`, with a size and a hash derived from both. */
export const fakeSibling = (id: string, path: string, bytes = 1_000): HubSiblingRaw => ({
  path,
  bytes,
  sha256: fakeSha(`${id}/${path}`),
});

/** A repo of the list call: no sizes, hashes or commit; a catalog's builders add their own tags and files. */
export const listedRepoOf = (id: string, overrides: Partial<HubRepoRaw> = {}): HubRepoRaw => ({
  id,
  author: id.split('/')[0] ?? 'owner',
  likes: 1,
  downloads: 10,
  tags: [],
  gated: false,
  widget: [],
  siblings: [],
  ...overrides,
});

/** An in-memory {@link HubCache}; the maps are public so a test can seed or inspect them. */
export interface MemoryHubCache<R extends HubRepoRaw, H> extends HubCache<R, H> {
  readonly lists: Map<string, Cached<readonly R[]>>;
  readonly repos: Map<string, Cached<CachedRepo<R>>>;
  readonly headers: Map<string, Cached<H>>;
}

/** Builds an empty in-memory cache. */
export const makeMemoryHubCache = <R extends HubRepoRaw, H>(): MemoryHubCache<R, H> => {
  const lists = new Map<string, Cached<readonly R[]>>();
  const repos = new Map<string, Cached<CachedRepo<R>>>();
  const headers = new Map<string, Cached<H>>();
  return {
    lists,
    repos,
    headers,
    list: (key) => Promise.resolve(lists.get(key)),
    putList: (key, record) => {
      lists.set(key, record);
      return Promise.resolve();
    },
    repo: (id) => Promise.resolve(repos.get(id)),
    putRepo: (id, record) => {
      repos.set(id, record);
      return Promise.resolve();
    },
    header: (sha256) => Promise.resolve(headers.get(sha256)),
    putHeader: (sha256, record) => {
      headers.set(sha256, record);
      return Promise.resolve();
    },
  };
};

/** A fixed clock and manual timers that move together: what a catalog's world needs to wait out a pause. */
export const makeHubTime = (iso: string) => {
  const clock = makeFixedClock(iso);
  const timers = makeManualTimers();
  return {
    clock,
    timers,
    /** Moves the fixed clock and the manual timers together. */
    advance: (ms: number): void => {
      clock.set(new Date(clock.now().getTime() + ms).toISOString());
      timers.advance(ms);
    },
  };
};

/** The first bytes of each picture format the fake `HubImages` sniffs. */
const MAGIC: Readonly<Record<HubImageType, readonly number[]>> = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff],
  webp: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
};

/** Bytes the fake `HubImages` sniffs as `type`: its magic, then `tail`. */
export const pictureBytes = (type: HubImageType, ...tail: number[]): Uint8Array =>
  Uint8Array.from([...MAGIC[type], ...tail]);

const sniffed = (bytes: Uint8Array): HubImageType | undefined =>
  (Object.keys(MAGIC) as HubImageType[]).find((type) =>
    MAGIC[type].every((byte, at) => byte === 0 || bytes[at] === byte),
  );

/** In-memory hub picture files: `files` maps a path to bytes; the recorders say what the use case asked. */
export interface MemoryHubImages extends HubImages {
  readonly files: Map<string, Uint8Array>;
  /** Each `putOriginal`: the key, the busy keys it was given (a copy) and the set itself (live). */
  readonly puts: { key: string; busy: string[]; live: ReadonlySet<string> }[];
  /** Each `readOriginal` that found a file (a use, for the least-recently-used sweep). */
  readonly touched: string[];
}

/** Builds empty in-memory hub picture storage: `originals/<key>.<ext>` and `previews/<key>_<size>.webp`. */
export const makeMemoryHubImages = (): MemoryHubImages => {
  const files = new Map<string, Uint8Array>();
  const puts: { key: string; busy: string[]; live: ReadonlySet<string> }[] = [];
  const touched: string[] = [];
  const previewPath = (key: string, size: number) => `previews/${key}_${String(size)}.webp`;
  return {
    files,
    puts,
    touched,
    readPreview: (key, size) => Promise.resolve(files.get(previewPath(key, size)) ?? null),
    previewTarget: previewPath,
    readOriginal: (key) => {
      const path = [...files.keys()].find((name) => name.startsWith(`originals/${key}.`));
      const bytes = path === undefined ? undefined : files.get(path);
      if (path === undefined || bytes === undefined) {
        return Promise.resolve(null);
      }
      touched.push(key);
      return Promise.resolve({ path, bytes, type: sniffed(bytes) });
    },
    putOriginal: (key, bytes, busy) => {
      const type = sniffed(bytes);
      const path = `originals/${key}.${type ?? 'bin'}`;
      files.set(path, bytes);
      puts.push({ key, busy: [...busy], live: busy });
      return Promise.resolve({ path, type });
    },
  };
};

/** An `ImageResizer` over {@link MemoryHubImages}: the "WebP" is the original's bytes with a `WEBP` marker in front. */
export const makeFakeImageResizer = (
  images: MemoryHubImages,
): ImageResizer & { readonly requests: ResizeRequest[]; readonly peak: () => number } => {
  const requests: ResizeRequest[] = [];
  let flying = 0;
  let highest = 0;
  return {
    requests,
    peak: () => highest,
    toWebp: async (request) => {
      requests.push(request);
      flying += 1;
      highest = Math.max(highest, flying);
      await Promise.resolve();
      const source = images.files.get(request.source);
      flying -= 1;
      if (source === undefined) {
        throw new AppError('NOT_FOUND', 'the original is gone');
      }
      images.files.set(request.target, Uint8Array.from([0x57, 0x45, 0x42, 0x50, ...source]));
    },
  };
};

/** `HubDownloads` over a map keyed `<repo>:<path>`, and the queue's figure of a repo's whole download by repo (`runs`). */
export const makeMemoryHubDownloads = (): HubDownloads & {
  readonly queue: Map<string, ReturnType<HubDownloads['stateOf']>>;
  readonly runs: Map<string, ReturnType<HubDownloads['runOf']>>;
} => {
  const queue = new Map<string, ReturnType<HubDownloads['stateOf']>>();
  const runs = new Map<string, ReturnType<HubDownloads['runOf']>>();
  return {
    queue,
    runs,
    runOf: (repo) => runs.get(repo),
    stateOf: (repo, path) => queue.get(`${repo}:${path}`),
  };
};

/**
 * A fake Hugging Face account table for the owners' pictures: `accounts` maps `organization:<name>` or `user:<name>` to the
 * picture address that account answers (any other account answers none, as a 404 does); `calls` lists every ask in order.
 */
export const makeFakeOwnerClient = (
  accounts: Readonly<Record<string, string>> = {},
): HubOwnerClient & { readonly calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    avatar: (kind, name) => {
      calls.push(`${kind}:${name}`);
      return Promise.resolve(accounts[`${kind}:${name}`] ?? null);
    },
  };
};

/** An in-memory {@link OwnerPictureCache}: `record` is what was written last. */
export const makeMemoryOwnerCache = (): OwnerPictureCache & {
  readonly record: () => Cached<StoredOwners> | undefined;
} => {
  let record: Cached<StoredOwners> | undefined;
  return {
    record: () => record,
    read: () => Promise.resolve(record),
    write: (next) => {
      record = next;
      return Promise.resolve();
    },
  };
};
