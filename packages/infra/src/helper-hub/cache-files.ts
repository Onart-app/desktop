import { join } from 'node:path';

import {
  HELPER_PICTURES_MAX,
  HelperKindSchema,
  HelperReasonSchema,
  HelperSourceSchema,
} from '@onart/contracts';
import { SOURCE_KEYS } from '@onart/core';
import { z } from 'zod';

import { readRecord, writeRecord } from '../hub/cache-record.ts';

import type { HelperCache, HelperEntry } from '@onart/core';

const FetchSchema = z.union([
  z.object({
    url: z.string(),
    bytes: z.number(),
    sha256: z.string().exactOptional(),
    gitBlob: z.string().exactOptional(),
  }),
  z.object({ repo: z.string(), path: z.string() }),
]);

const EntrySchema = z.object({
  kind: HelperKindSchema,
  file: z.string(),
  name: z.string(),
  source: HelperSourceSchema,
  author: z.string().exactOptional(),
  license: z.string().exactOptional(),
  architecture: z.string().exactOptional(),
  scale: z.number().exactOptional(),
  tags: z.array(z.string()),
  date: z.string().exactOptional(),
  description: z.string().exactOptional(),
  bytes: z.number().exactOptional(),
  sha256: z.string().exactOptional(),
  page: z.string().exactOptional(),
  fetch: FetchSchema.exactOptional(),
  reason: HelperReasonSchema.exactOptional(),
  detail: z.string().exactOptional(),
  gated: z.literal(true).exactOptional(),
  pictures: z
    .array(
      z.object({
        after: z.string(),
        before: z.string().exactOptional(),
        caption: z.string().exactOptional(),
      }),
    )
    .max(HELPER_PICTURES_MAX)
    .exactOptional(),
  crown: z.literal(true).exactOptional(),
});

/**
 * core's `HelperCache`: one JSON file per source under `dir` (`<data>/cache/hub/helpers/lists/<key>.json`), the keys the set of
 * `SOURCE_KEYS`, so the cache never holds more than four files (the last list of a source stays while it cannot be reached). Disposable
 * like the other hub caches: a missing, broken or out-of-shape file is a miss; every write goes through `.part` and a rename; any other
 * key never becomes a file name.
 */
export function makeHelperCacheFiles(dir: string): HelperCache {
  const fileOf = (key: string): string | undefined =>
    (SOURCE_KEYS as readonly string[]).includes(key)
      ? join(dir, 'lists', `${key}.json`)
      : undefined;
  return {
    list: (key) => readRecord<HelperEntry[]>(fileOf(key), z.array(EntrySchema)),
    putList: (key, value) => writeRecord(fileOf(key), value),
  };
}
