import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { HfRepoIdSchema, Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { Cached } from '@onart/core';
import type { ZodType } from 'zod';

/** The shell of a record on disk; `data` is checked by the caller's schema. */
const record = <T>(data: ZodType<T>) => z.object({ version: z.literal(1), at: z.number(), data });

/**
 * A cache record from `file`: `{ version: 1, at, data }` with `data` checked by `schema`. A missing file (or an
 * `undefined` path, from a key that is no file name), a broken one or one out of shape is a miss, never an error.
 */
export async function readRecord<T>(
  file: string | undefined,
  schema: ZodType<T>,
): Promise<Cached<T> | undefined> {
  if (file === undefined) {
    return undefined;
  }
  try {
    const parsed = record(schema).safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? { at: parsed.data.at, data: parsed.data.data } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Writes a cache record through `.part` and a rename.
 * @throws {Error} when `file` is `undefined` (the key was no file name); {@link writeAtomic}'s `INTERNAL` on a disk failure.
 */
export async function writeRecord(file: string | undefined, value: Cached<unknown>): Promise<void> {
  if (file === undefined) {
    throw new Error('The cache key is not valid');
  }
  await writeAtomic(file, JSON.stringify({ version: 1, at: value.at, data: value.data }));
}

/** The list key of a wide search: `search__` and the first 16 hex digits of the query's sha256. */
export const SEARCH_KEY = /^search__[0-9a-f]{16}$/;

/** The list key of a Civitai list: `civitai__` and the first 16 hex digits of the sha256 of its base names and query. */
const CIVITAI_KEY = /^civitai__[0-9a-f]{16}$/;

/** A list key that is a hash (a wide search, a Civitai list): its file is named by it, and each text typed makes one, so the oldest go. */
export const isHashedListKey = (key: string): boolean =>
  SEARCH_KEY.test(key) || CIVITAI_KEY.test(key);

/** The wide searches a catalog keeps on disk: each text typed is a file, so the oldest go. */
const SEARCH_LISTS_KEPT = 32;

/** Writes a list's record; a wide search's also drops the oldest searches beyond {@link SEARCH_LISTS_KEPT} from the folder. */
export async function writeListRecord(
  key: string,
  file: string | undefined,
  value: Cached<unknown>,
): Promise<void> {
  await writeRecord(file, value);
  if (file === undefined || !isHashedListKey(key)) {
    return;
  }
  const lists = dirname(file);
  const names = (await readdir(lists)).filter((name) =>
    SEARCH_KEY.test(name.replace(/\.json$/, '')),
  );
  if (names.length <= SEARCH_LISTS_KEPT) {
    return;
  }
  const dated = await Promise.all(
    names.map(async (name) => ({
      name,
      at: (await stat(join(lists, name))).mtimeMs,
    })),
  );
  const oldest = dated.toSorted((a, b) => a.at - b.at).slice(0, names.length - SEARCH_LISTS_KEPT);
  await Promise.all(oldest.map(({ name }) => rm(join(lists, name), { force: true })));
}

/** `owner/repo` as a file name; `undefined` for anything that is not a repo id. */
export const repoSlug = (id: string): string | undefined => {
  const parsed = HfRepoIdSchema.safeParse(id);
  return parsed.success && !parsed.data.split('/').some((part) => part.startsWith('.'))
    ? parsed.data.replace('/', '__')
    : undefined;
};

/** `<dir>/repos/<owner>__<repo>.json`, or `undefined` when `id` is not a repo id. */
export const repoCacheFile = (dir: string, id: string): string | undefined => {
  const slug = repoSlug(id);
  return slug === undefined ? undefined : join(dir, 'repos', `${slug}.json`);
};

/** `<dir>/headers/<sha256>.json`, or `undefined` when `sha256` is not 64 lowercase hex digits. */
export const headerCacheFile = (dir: string, sha256: string): string | undefined =>
  Sha256Schema.safeParse(sha256).success ? join(dir, 'headers', `${sha256}.json`) : undefined;
