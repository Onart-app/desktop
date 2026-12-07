import { z } from 'zod';

import type { FilterFieldDef } from './catalog-filter.ts';

// The provider of a catalog row: the host the model's files come from, one set for every catalog
// («LoRA», «Мовні моделі», «Генерація зображень», «Допоміжні моделі»). The SPA draws its logo on a card and a page and offers the choice by the
// search; agents read it as a field of a row and filter by it.

/**
 * The providers a row can come from: Hugging Face's listings, OpenModelDB's list, a GitHub tree, Civitai's
 * list («LoRA» only) and `local` (a file of the user's own that no list names).
 */
export const PROVIDERS = ['huggingface', 'openmodeldb', 'github', 'civitai', 'local'] as const;
/** The host a row's files come from. */
export const ProviderSchema = z.enum(PROVIDERS);
/** The host a row's files come from. */
export type Provider = z.infer<typeof ProviderSchema>;

/** The filter field every catalog declares for the provider: multi, the values are {@link PROVIDERS}; the head's choice and the popover's «Джерело» read the same value. */
export const PROVIDER_FIELD = {
  id: 'provider',
  kind: 'multi',
} as const satisfies FilterFieldDef;

/** The owner part of a «LoRA» repo id that stands for a Civitai model (`civitai/<model id>`): the namespace is the studio's alone, Hugging Face lists skip it. */
export const CIVITAI_OWNER = 'civitai';

/** The host Civitai's pictures are served from: the one host besides Hugging Face's whose pictures the studio takes. */
export const CIVITAI_IMAGE_HOST = 'image.civitai.com';

/** The repo id of the Civitai model `modelId`. */
export const civitaiRepoId = (modelId: number): string => `${CIVITAI_OWNER}/${String(modelId)}`;

/** The file path of a Civitai version's file in a repo (`<version id>/<file name>`), the way a Hugging Face file has its path in its repo. */
export const civitaiFilePath = (versionId: number, name: string): string =>
  `${String(versionId)}/${name}`;

/** The one place a repo id says its provider: `civitai/<model id>` is Civitai's, every other id Hugging Face's. */
export const providerOfRepo = (repo: string): 'civitai' | 'huggingface' =>
  /^civitai\/\d+$/.test(repo) ? 'civitai' : 'huggingface';

/** The Civitai model id of a repo id, or `undefined` for a repo of another provider. */
export function civitaiModelOf(repo: string): number | undefined {
  return providerOfRepo(repo) === 'civitai'
    ? Number(repo.slice(CIVITAI_OWNER.length + 1))
    : undefined;
}

/** The Civitai version id a file path names (`<version id>/<file name>`), or `undefined` for a path that does not. */
export function civitaiVersionOf(path: string): number | undefined {
  const head = /^(\d+)\/[^/]+$/.exec(path)?.[1];
  return head === undefined ? undefined : Number(head);
}
