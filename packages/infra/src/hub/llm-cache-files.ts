import { join } from 'node:path';

import { DocSchema, GgufHeaderSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  SEARCH_KEY,
  headerCacheFile,
  readRecord,
  repoCacheFile,
  writeRecord,
} from './cache-record.ts';
import { makeCacheTrim } from './cache-trim.ts';
import { LlmRepoRawSchema } from './hf-schemas.ts';

import type { CacheTrimOptions, HubCacheTrim } from './cache-trim.ts';
import type { LlmCachedRepo, LlmHubCache, LlmRepoRaw } from '@onart/core';

const RepoRecordSchema = z.object({
  repo: LlmRepoRawSchema,
  readme: z.object({ revision: z.string(), doc: DocSchema }).exactOptional(),
});

/** The list keys the hub uses: `catalog`, or `search__` and the first 16 hex digits of the query's sha256. */
const isListKey = (key: string): boolean => key === 'catalog' || SEARCH_KEY.test(key);

/**
 * core's `LlmHubCache` as JSON files under `dir` (`<data>/cache/hub/llm`): `lists/<key>.json`,
 * `repos/<owner>__<repo>.json` and `headers/<sha256>.json` (the facts of a GGUF header, never the file's bytes). Like
 * `makeHubCacheFiles` it is disposable: a missing, broken or out-of-shape file is a miss, never an error; every write
 * goes through `.part` and a rename; a key that is not a list key, repo id or sha256 never becomes a file name.
 */
export function makeLlmCacheFiles(
  dir: string,
  trimming: CacheTrimOptions = {},
): LlmHubCache & HubCacheTrim {
  const listFile = (key: string): string | undefined =>
    isListKey(key) ? join(dir, 'lists', `${key}.json`) : undefined;
  const { trim, putList } = makeCacheTrim(dir, trimming);

  return {
    trim,
    list: (key) => readRecord<LlmRepoRaw[]>(listFile(key), z.array(LlmRepoRawSchema)),
    putList: (key, value) => putList(key, listFile(key), value),
    repo: (id) => readRecord<LlmCachedRepo>(repoCacheFile(dir, id), RepoRecordSchema),
    putRepo: (id, value) => writeRecord(repoCacheFile(dir, id), value),
    header: (sha256) => readRecord(headerCacheFile(dir, sha256), GgufHeaderSchema),
    putHeader: (sha256, value) => writeRecord(headerCacheFile(dir, sha256), value),
  };
}
