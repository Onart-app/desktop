/**
 * The family search of the template catalog: Hugging Face's own model search by a family's name, most downloaded
 * first, anonymous. It only lists candidates; core picks the base that stands for the family.
 */
import { z } from 'zod';

import { hubFailure } from '../hub/hf-errors.ts';
import { makeHfHttp } from '../hub/hf-http.ts';
import { jsonOf } from '../hub/hf-urls.ts';

import type { FamilySearch } from '@onart/core';

/** How many repos of the answer are read: a family's own repo is among the first by downloads. */
const SEARCH_LIMIT = 30;

const HitSchema = z.object({ id: z.string().min(1), downloads: z.number().optional() });

/** A search over Hugging Face; `fetchImpl` is for tests. A failure is an `AppError` of the hub (offline, rate limit, http). */
export function makeFamilySearch(
  fetchImpl: typeof fetch = fetch,
  baseUrl = 'https://huggingface.co',
): FamilySearch {
  const http = makeHfHttp({
    fetch: fetchImpl,
    baseUrl,
    token: () => undefined,
    timeoutMs: 15_000,
    now: Date.now,
  });
  return (family) => {
    const query = new URLSearchParams({
      search: family,
      sort: 'downloads',
      direction: '-1',
      limit: String(SEARCH_LIMIT),
    });
    return http.run(async (call) => {
      const body = await jsonOf(await call.get(`${baseUrl}/api/models?${query.toString()}`));
      if (!Array.isArray(body)) {
        throw hubFailure('format', 'The Hugging Face search answer is not an array');
      }
      return (body as unknown[]).flatMap((item) => {
        const hit = HitSchema.safeParse(item);
        return hit.success ? [{ id: hit.data.id, downloads: hit.data.downloads ?? 0 }] : [];
      });
    });
  };
}
