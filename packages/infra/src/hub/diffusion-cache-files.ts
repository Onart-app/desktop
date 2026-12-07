import { join } from 'node:path';

import { DocSchema, LOCAL_READ_REV, LocalReadSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  SEARCH_KEY,
  headerCacheFile,
  readRecord,
  repoCacheFile,
  writeListRecord,
  writeRecord,
} from './cache-record.ts';
import { makeCacheTrim } from './cache-trim.ts';
import { HubRepoRawSchema } from './hf-schemas.ts';

import type { CacheTrimOptions, HubCacheTrim } from './cache-trim.ts';
import type { Cached, CachedRepo, DiffusionHubCache, HubRepoRaw } from '@onart/core';

const RepoRecordSchema = z.object({
  repo: HubRepoRawSchema,
  readme: z.object({ revision: z.string(), doc: DocSchema }).exactOptional(),
});

/** A header kept by the reader of the current version: one an older reader made is read again. */
const HeaderSchema = LocalReadSchema.extend({ rev: z.literal(LOCAL_READ_REV) });

/** The list keys the door uses: `catalog`, or `search__` and the first 16 hex digits of the query's sha256. */
const isListKey = (key: string): boolean => key === 'catalog' || SEARCH_KEY.test(key);

/**
 * core's `DiffusionHubCache` as JSON files under `dir` (`<data>/cache/hub/diffusion`): `lists/<key>.json`, `repos/<owner>__<repo>.json` and
 * `headers/<sha256>.json` (what a file's header says of its family, never the file's bytes). Like the other hub caches it is disposable: a
 * missing, broken or out-of-shape file is a miss, never an error (so is a header read by an older reader); every write goes through
 * `.part` and a rename; a key that is not a list key, repo id or sha256 never becomes a file name.
 */
export function makeDiffusionCacheFiles(
  dir: string,
  trimming: CacheTrimOptions = {},
): DiffusionHubCache & HubCacheTrim {
  const { trim, afterList } = makeCacheTrim(dir, trimming);
  const lists = listsIn(dir);
  return {
    trim,
    ...lists,
    putList: async (key, value) => {
      await lists.putList(key, value);
      afterList();
    },
    ...reposIn(dir),
    ...headersIn(dir),
  };
}

/** The file of a list, or `undefined` for a key that is no list key. */
function listPath(dir: string, key: string): string | undefined {
  return isListKey(key) ? join(dir, 'lists', `${key}.json`) : undefined;
}

/** The lists: one file a key. */
function listsIn(dir: string): Pick<DiffusionHubCache, 'list' | 'putList'> {
  return {
    list: (key) => readRecord<HubRepoRaw[]>(listPath(dir, key), z.array(HubRepoRawSchema)),
    putList: (key, value) => writeListRecord(key, listPath(dir, key), value),
  };
}

/** The repos' details: one file a repo. */
function reposIn(dir: string): Pick<DiffusionHubCache, 'repo' | 'putRepo'> {
  return {
    repo: (id) => readRecord<CachedRepo>(repoCacheFile(dir, id), RepoRecordSchema),
    putRepo: (id, value: Cached<CachedRepo>) => writeRecord(repoCacheFile(dir, id), value),
  };
}

/** The headers: one file a sha256. */
function headersIn(dir: string): Pick<DiffusionHubCache, 'header' | 'putHeader'> {
  return {
    header: (sha256) => readRecord(headerCacheFile(dir, sha256), HeaderSchema),
    putHeader: (sha256, value) => writeRecord(headerCacheFile(dir, sha256), value),
  };
}
