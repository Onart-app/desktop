import { join } from 'node:path';

import { DocSchema, HubCompatibilitySchema } from '@onart/contracts';
import { z } from 'zod';

import {
  headerCacheFile,
  isHashedListKey,
  readRecord,
  repoCacheFile,
  repoSlug,
  writeRecord,
} from './cache-record.ts';
import { makeCacheTrim } from './cache-trim.ts';
import { HubRepoRawSchema } from './hf-schemas.ts';

import type { CacheTrimOptions, HubCacheTrim } from './cache-trim.ts';
import type { CachedRepo, HeaderRead, HubRepoRaw, LoraHubCache, StoredVerdicts } from '@onart/core';

const HeaderReadSchema = z.union([
  z.object({
    header: z.object({
      metadata: z.record(z.string(), z.string()),
      tensors: z.array(z.object({ key: z.string(), shape: z.array(z.int().nonnegative()) })),
    }),
  }),
  z.object({ error: z.string() }),
]);

const VerdictsSchema = z.record(
  z.string(),
  z.object({ compatibility: HubCompatibilitySchema, reason: z.string().exactOptional() }),
);

const RepoRecordSchema = z.object({
  repo: HubRepoRawSchema,
  readme: z.object({ revision: z.string(), doc: DocSchema }).exactOptional(),
});

/**
 * core's `LoraHubCache` as JSON files under `dir` (`<data>/cache/hub`): `lists/<base>.json` (and `lists/search__<16 hex>.json` for a wide search, `lists/civitai__<16 hex>.json` for a Civitai list), `repos/<repo>.json`,
 * `headers/<sha256>.json` (the keys and shapes of a safetensors header, never tensor data), `verdicts.json` (what the
 * list judged of those headers, so a restart judges only new files; core bounds it). Disposable like the other
 * caches: a missing, broken or out-of-shape file is a miss, never an error; every write goes through `.part` and a
 * rename.
 */
export function makeHubCacheFiles(
  dir: string,
  trimming: CacheTrimOptions = {},
): LoraHubCache & HubCacheTrim {
  const listFile = (base: string): string | undefined => {
    const slug = isHashedListKey(base) ? base : repoSlug(base);
    return slug === undefined ? undefined : join(dir, 'lists', `${slug}.json`);
  };
  const { trim, putList } = makeCacheTrim(dir, trimming);

  return {
    trim,
    list: (base) => readRecord<HubRepoRaw[]>(listFile(base), z.array(HubRepoRawSchema)),
    putList: (base, value) => putList(base, listFile(base), value),
    repo: (id) => readRecord<CachedRepo>(repoCacheFile(dir, id), RepoRecordSchema),
    putRepo: (id, value) => writeRecord(repoCacheFile(dir, id), value),
    header: (sha256) => readRecord<HeaderRead>(headerCacheFile(dir, sha256), HeaderReadSchema),
    putHeader: (sha256, value) => writeRecord(headerCacheFile(dir, sha256), value),
    verdicts: () => readRecord<StoredVerdicts>(join(dir, 'verdicts.json'), VerdictsSchema),
    putVerdicts: (value) => writeRecord(join(dir, 'verdicts.json'), value),
  };
}
