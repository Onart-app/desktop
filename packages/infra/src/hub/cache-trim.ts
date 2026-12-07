import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { readRecord, repoSlug, writeListRecord } from './cache-record.ts';

import type { Cached } from '@onart/core';

/**
 * How many repo records, and how many header files, one hub cache keeps beyond what it must: the repos of its cached lists and the
 * files that are installed. A list holds about 1,500 repos and a catalog keeps a handful of lists, so five thousand is a few
 * lists' worth with room for the repos a person opened; past it the oldest written go first. Disk numbers of the user's PC may
 * move it.
 */
const HUB_RECORDS_KEPT = 5_000;

/**
 * The least time between two background trims of one cache, one hour. A trim reads every list and record file once a folder passes
 * `HUB_RECORDS_KEPT`, thousands of files, so a list refresh (each typed search too) must never start one each time; the bound is
 * soft, so an hour's drift past it costs nothing.
 */
const HUB_TRIM_EVERY_MS = 3_600_000;

/** What `makeCacheTrim` gives: the awaitable trim and the hook a stored list calls. */
export interface CacheTrimmer {
  /** Trims now, after any trim running; never rejects (a failure goes to `warn` once). */
  trim: () => Promise<void>;
  /** Starts a trim in the background unless one runs or the last started less than `HUB_TRIM_EVERY_MS` ago; never waits, never throws. */
  afterList: () => void;
  /** Writes a list's record to `file` (see `writeListRecord`), then calls `afterList`. */
  putList: (key: string, file: string | undefined, value: Cached<unknown>) => Promise<void>;
}

/** What a cache must keep whatever its size: the repo ids and the file hashes of what is installed from it. */
export interface CacheKeeps {
  readonly repos: readonly string[];
  readonly headers: readonly string[];
}

/** What `makeCacheTrim` can be tuned with. */
export interface CacheTrimOptions {
  /** Records and headers kept beyond what must stay; `HUB_RECORDS_KEPT`. */
  kept?: number;
  /** The repos and header hashes of the installed files, read at each trim; none by default. */
  installed?: () => Promise<CacheKeeps> | CacheKeeps;
  /** Where the first failed trim is reported, once; a process warning by default. */
  warn?: (message: string) => void;
}

/** What a hub cache adds to its port: the trim, run at the start by whoever owns the cache and after each list it stores. */
export interface HubCacheTrim {
  /** Trims the records and headers above the bound (see {@link makeCacheTrim}); never rejects. */
  trim(): Promise<void>;
}

/** A list's repos, read for their ids alone: a repo that does not parse as a whole still names its record. */
const ListedSchema = z.array(z.looseObject({ id: z.string() }).optional().catch(undefined));

/** A repo record read for the hashes of its files alone. */
const SiblingsSchema = z.object({
  repo: z.object({
    siblings: z.array(z.looseObject({ sha256: z.string().optional() }).optional().catch(undefined)),
  }),
});

/** The `.json` files of a folder; a folder never written is an empty cache. */
const jsonNames = (dir: string): Promise<string[]> =>
  readdir(dir).then(
    (found) => found.filter((name) => name.endsWith('.json')),
    () => [],
  );

/** The record names (`<owner>__<repo>`) every cached list of `dir` names. */
async function listedRepos(dir: string): Promise<Set<string>> {
  const slugs = new Set<string>();
  for (const name of await jsonNames(join(dir, 'lists'))) {
    const record = await readRecord(join(dir, 'lists', name), ListedSchema);
    for (const repo of record?.data ?? []) {
      const slug = repo === undefined ? undefined : repoSlug(repo.id);
      if (slug !== undefined) {
        slugs.add(slug);
      }
    }
  }
  return slugs;
}

/** Deletes the `excess` oldest written of the files `candidates` in `folder`. */
async function dropOldest(
  folder: string,
  candidates: readonly string[],
  excess: number,
): Promise<void> {
  const dated = await Promise.all(
    candidates.map(async (name) => ({
      name,
      at: (await stat(join(folder, name)).catch(() => undefined))?.mtimeMs ?? 0,
    })),
  );
  const oldest = dated.toSorted((a, b) => a.at - b.at).slice(0, Math.max(0, excess));
  await Promise.all(oldest.map(({ name }) => rm(join(folder, name), { force: true })));
}

/** The hashes of the files the repo records `files` of `folder` name. */
async function namedHashes(folder: string, files: readonly string[]): Promise<Set<string>> {
  const hashes = new Set<string>();
  for (const name of files) {
    const record = await readRecord(join(folder, name), SiblingsSchema);
    for (const sibling of record?.data.repo.siblings ?? []) {
      if (sibling?.sha256 !== undefined) {
        hashes.add(sibling.sha256);
      }
    }
  }
  return hashes;
}

/** Drops the oldest repo records above `kept` that no cached list and no installed file names. */
async function trimRepos(
  dir: string,
  repos: readonly string[],
  kept: number,
  installed: readonly string[],
): Promise<void> {
  const stay = await listedRepos(dir);
  for (const id of installed) {
    const slug = repoSlug(id);
    if (slug !== undefined) {
      stay.add(slug);
    }
  }
  const loose = repos.filter((name) => !stay.has(name.replace(/\.json$/, '')));
  await dropOldest(join(dir, 'repos'), loose, repos.length - kept);
}

/** Drops the oldest headers above `kept` that no kept repo record and no installed file names. */
async function trimHeaders(
  dir: string,
  headers: readonly string[],
  kept: number,
  installed: readonly string[],
): Promise<void> {
  const named = await namedHashes(join(dir, 'repos'), await jsonNames(join(dir, 'repos')));
  installed.forEach((sha) => named.add(sha));
  const loose = headers.filter((name) => !named.has(name.replace(/\.json$/, '')));
  await dropOldest(join(dir, 'headers'), loose, headers.length - kept);
}

/** One trim of the cache under `dir`: repo records first, then the headers the kept records leave unnamed. */
async function trimOnce(dir: string, options: CacheTrimOptions): Promise<void> {
  const kept = options.kept ?? HUB_RECORDS_KEPT;
  const repos = await jsonNames(join(dir, 'repos'));
  const headers = await jsonNames(join(dir, 'headers'));
  if (repos.length <= kept && headers.length <= kept) {
    return;
  }
  const installed = await options.installed?.();
  if (repos.length > kept) {
    await trimRepos(dir, repos, kept, installed?.repos ?? []);
  }
  if (headers.length > kept) {
    await trimHeaders(dir, headers, kept, installed?.headers ?? []);
  }
}

/**
 * The trim of the hub cache under `dir` (`repos/<repo>.json`, `headers/<sha256>.json`): when a folder holds more than the bound, the
 * oldest written files go, except the repo records the cache's lists name and the installed files' repos, and the headers the
 * kept records name and the installed files' hashes. Trims run one at a time; a file that cannot be read or removed is left
 * for the next trim, so the trim never fails its caller.
 */
export function makeCacheTrim(dir: string, options: CacheTrimOptions = {}): CacheTrimmer {
  let running: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let lastStart: number | undefined;
  let warned = false;
  const warn =
    options.warn ??
    ((message: string) => {
      process.emitWarning(message);
    });
  const trim = (): Promise<void> => {
    lastStart = Date.now();
    pending += 1;
    const next = running.then(() => trimOnce(dir, options));
    running = next.catch(() => undefined);
    return next
      .catch((error: unknown) => {
        if (!warned) {
          warned = true;
          warn(`the hub cache trim of ${dir} failed: ${String(error)}`);
        }
      })
      .finally(() => {
        pending -= 1;
      });
  };
  const afterList = (): void => {
    const due = lastStart === undefined || Date.now() - lastStart >= HUB_TRIM_EVERY_MS;
    if (pending === 0 && due) {
      void trim();
    }
  };
  const putList = async (
    key: string,
    file: string | undefined,
    value: Cached<unknown>,
  ): Promise<void> => {
    await writeListRecord(key, file, value);
    afterList();
  };
  return { trim, afterList, putList };
}
