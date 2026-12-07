import { HfRepoIdSchema, Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import type { HubRepoRaw, HubSiblingRaw, HubWidgetRaw, LlmRepoRaw } from '@onart/core';

/**
 * The boundary with Hugging Face's JSON: loose objects that read only the fields the hub uses.
 * Every optional field falls back (`catch`) instead of failing, so one odd value in a card never hides the repo;
 * an item with no usable `id` is skipped by the caller.
 */

const SHA256 = /^[0-9a-f]{64}$/i;

const text = z.string().optional().catch(undefined);
const count = z.number().nonnegative().catch(0);

const LfsSchema = z
  .object({
    sha256: z.string().regex(SHA256).optional().catch(undefined),
    oid: z.string().regex(SHA256).optional().catch(undefined),
    size: z.number().int().positive().optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

const SiblingSchema = z.object({
  rfilename: z.string().min(1),
  blobId: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional()
    .catch(undefined),
  size: z.number().int().positive().optional().catch(undefined),
  lfs: LfsSchema,
});

const WidgetSchema = z.object({
  text,
  output: z.object({ url: text }).optional().catch(undefined),
});

const EMPTY_CARD = {
  license: undefined,
  license_link: undefined,
  instance_prompt: undefined,
  base_model: undefined,
  widget: [],
};

const CardSchema = z
  .object({
    license: text,
    license_link: text,
    instance_prompt: text,
    base_model: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .catch(undefined),
    widget: z.array(WidgetSchema.catch({ text: undefined, output: undefined })).catch([]),
  })
  .catch(EMPTY_CARD);

/** The `gguf` object of a GGUF repo (`expand[]=gguf`): what its main file declares. */
const GgufSchema = z
  .object({
    architecture: text,
    context_length: z.int().positive().optional().catch(undefined),
    total: z.int().positive().optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

/** One model object of `GET /api/models` or `GET /api/models/<id>`, as far as the hub reads it. */
const ApiRepoSchema = z.object({
  id: z.string().optional().catch(undefined),
  author: text,
  likes: count,
  downloads: count,
  createdAt: text,
  lastModified: text,
  tags: z.array(z.string()).catch([]),
  gated: z.union([z.boolean(), z.string()]).catch(false),
  private: z.boolean().catch(false),
  disabled: z.boolean().catch(false),
  pipeline_tag: text,
  gguf: GgufSchema,
  sha: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional()
    .catch(undefined),
  cardData: CardSchema,
  siblings: z.array(SiblingSchema.optional().catch(undefined)).catch([]),
});

type ApiRepo = z.infer<typeof ApiRepoSchema>;

const lfsHash = (lfs: z.infer<typeof SiblingSchema>['lfs']): string | undefined =>
  (lfs?.sha256 ?? lfs?.oid)?.toLowerCase();

const sizeOf = (item: z.infer<typeof SiblingSchema>): number | undefined =>
  item.lfs?.size ?? item.size;

const sibling = (item: z.infer<typeof SiblingSchema>): HubSiblingRaw => {
  const sha256 = lfsHash(item.lfs);
  const bytes = sizeOf(item);
  return {
    path: item.rfilename,
    ...(bytes === undefined ? {} : { bytes }),
    ...(sha256 === undefined ? {} : { sha256 }),
    ...(item.blobId === undefined ? {} : { blobId: item.blobId }),
  };
};

const widget = (item: z.infer<typeof WidgetSchema>): HubWidgetRaw => ({
  ...(item.text === undefined ? {} : { prompt: item.text }),
  ...(item.output?.url === undefined ? {} : { image: item.output.url }),
});

/** `{ [key]: value }`, or nothing when the value is missing or an empty string. */
const present = <K extends string>(
  key: K,
  value: string | undefined,
): Partial<Record<K, string>> =>
  value === undefined || value === '' ? {} : ({ [key]: value } as Partial<Record<K, string>>);

/** The top-level optional fields that are present. */
const metaFields = (api: ApiRepo): Partial<HubRepoRaw> => ({
  ...present('createdAt', api.createdAt),
  ...present('lastModified', api.lastModified),
  ...present('pipelineTag', api.pipeline_tag),
  ...present('sha', api.sha),
});

/** The card's fields that exist as non-empty strings. */
const cardFields = (card: ApiRepo['cardData']): Partial<HubRepoRaw> => ({
  ...present('license', card.license),
  ...present('licenseLink', card.license_link),
  ...present('instancePrompt', card.instance_prompt),
});

const isGated = (api: ApiRepo): boolean =>
  (api.gated !== false && api.gated !== '') || api.private || api.disabled;

const siblingsOf = (api: ApiRepo): HubSiblingRaw[] =>
  api.siblings.flatMap((item) => (item === undefined ? [] : [sibling(item)]));

const shape = (id: string, api: ApiRepo): HubRepoRaw => ({
  id,
  author: api.author ?? id.split('/')[0] ?? id,
  likes: api.likes,
  downloads: api.downloads,
  tags: api.tags,
  gated: isGated(api),
  widget: api.cardData.widget.map(widget),
  siblings: siblingsOf(api),
  ...metaFields(api),
  ...cardFields(api.cardData),
});

/** `gguf` and `base_model` of the item, for the LLM hub: only what is present and usable. */
const llmFields = (api: ApiRepo): Partial<LlmRepoRaw> => {
  const { gguf } = api;
  const base = HfRepoIdSchema.safeParse(
    Array.isArray(api.cardData.base_model) ? api.cardData.base_model[0] : api.cardData.base_model,
  );
  const facts = {
    ...present('architecture', gguf?.architecture),
    ...(gguf?.context_length === undefined ? {} : { contextLength: gguf.context_length }),
    ...(gguf?.total === undefined ? {} : { totalParams: gguf.total }),
  };
  return {
    ...(Object.keys(facts).length === 0 ? {} : { gguf: facts }),
    ...(base.success ? { baseModel: base.data } : {}),
  };
};

const llmShape = (id: string, api: ApiRepo): LlmRepoRaw => ({
  ...shape(id, api),
  ...llmFields(api),
});

/**
 * One item of a list answer as a repo, or `undefined` when it is not usable (not an object, or no valid
 * `<owner>/<repo>` id). A broken item never fails the list.
 */
export function repoFromListItem(item: unknown): HubRepoRaw | undefined {
  const parsed = ApiRepoSchema.safeParse(item);
  if (!parsed.success) {
    return undefined;
  }
  const id = HfRepoIdSchema.safeParse(parsed.data.id);
  return id.success ? shape(id.data, parsed.data) : undefined;
}

/**
 * The answer of the repo call as a repo called `id` (the caller's id, so the cache key and the record agree). It is
 * read for both hubs: the LLM hub's `gguf` and `baseModel` come along when the answer has them.
 * @returns `undefined` when the answer is not an object.
 */
export function repoFromDetail(id: string, answer: unknown): LlmRepoRaw | undefined {
  const parsed = ApiRepoSchema.safeParse(answer);
  return parsed.success ? llmShape(id, parsed.data) : undefined;
}

/** A list item of the GGUF list as an LLM repo (`gguf` and `baseModel` read too); `undefined` as {@link repoFromListItem}. */
export function llmRepoFromListItem(item: unknown): LlmRepoRaw | undefined {
  const parsed = ApiRepoSchema.safeParse(item);
  if (!parsed.success) {
    return undefined;
  }
  const id = HfRepoIdSchema.safeParse(parsed.data.id);
  return id.success ? llmShape(id.data, parsed.data) : undefined;
}

/** `HubRepoRaw` as the JSON cache stores it: checked again on every read, a mismatch is a miss. */
export const HubRepoRawSchema = z.object({
  id: HfRepoIdSchema,
  author: z.string(),
  title: z.string().exactOptional(),
  likes: z.number(),
  downloads: z.number(),
  createdAt: z.string().exactOptional(),
  lastModified: z.string().exactOptional(),
  tags: z.array(z.string()),
  gated: z.boolean(),
  pipelineTag: z.string().exactOptional(),
  license: z.string().exactOptional(),
  licenseLink: z.string().exactOptional(),
  instancePrompt: z.string().exactOptional(),
  widget: z.array(
    z.object({ prompt: z.string().exactOptional(), image: z.string().exactOptional() }),
  ),
  siblings: z.array(
    z.object({
      path: z.string(),
      bytes: z.number().exactOptional(),
      sha256: Sha256Schema.exactOptional(),
      blobId: z.string().exactOptional(),
      base: z.string().exactOptional(),
    }),
  ),
  sha: z.string().exactOptional(),
});

/** `LlmRepoRaw` as the LLM hub's JSON cache stores it: {@link HubRepoRawSchema} plus the GGUF facts. */
export const LlmRepoRawSchema = HubRepoRawSchema.extend({
  gguf: z
    .object({
      architecture: z.string().exactOptional(),
      contextLength: z.number().exactOptional(),
      totalParams: z.number().exactOptional(),
    })
    .exactOptional(),
  baseModel: HfRepoIdSchema.exactOptional(),
});
