import { z } from 'zod';

import type {
  CivitaiCommercialUse,
  CivitaiFileRaw,
  CivitaiImageRaw,
  CivitaiModelRaw,
  CivitaiVersionRaw,
} from '@onart/core';

// Civitai's JSON at the boundary (checked against the public API): every field is optional until proven, a broken file, picture
// or version is dropped, and a model that is no LoRA or has no id is no model. The answers are sparse: `trainedWords`, `description` and `meta`
// are absent when empty, and an archived model is a 404, not a record.

const FileSchema = z.object({
  name: z.string().min(1),
  sizeKB: z.number().nonnegative(),
  type: z.string().optional(),
  primary: z.boolean().optional(),
  metadata: z.object({ format: z.string().nullish() }).nullish(),
  hashes: z.object({ SHA256: z.string().nullish() }).nullish(),
});

const ImageSchema = z.object({
  url: z.url(),
  type: z.string().optional(),
  nsfwLevel: z.number().optional(),
  meta: z.object({ prompt: z.string().nullish() }).nullish(),
});

const VersionSchema = z.object({
  id: z.number().int().positive(),
  baseModel: z.string().default(''),
  trainedWords: z.array(z.string()).default([]),
  files: z.array(z.unknown()).default([]),
  images: z.array(z.unknown()).default([]),
  availability: z.string().nullish(),
  earlyAccessEndsAt: z.string().nullish(),
  publishedAt: z.string().nullish(),
});

const ModelSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  type: z.string().optional(),
  description: z.string().nullish(),
  nsfw: z.boolean().default(false),
  stats: z
    .object({
      downloadCount: z.number().optional(),
      thumbsUpCount: z.number().optional(),
    })
    .nullish(),
  creator: z.object({ username: z.string().nullish() }).nullish(),
  allowCommercialUse: z.union([z.array(z.string()), z.string()]).nullish(),
  modelVersions: z.array(z.unknown()).default([]),
});

/** The model types a «LoRA» row may be: Civitai's own LoRA kinds. */
const LORA_TYPES = new Set(['LORA', 'LoCon', 'DoRA']);
const COMMERCIAL_USES = new Set<CivitaiCommercialUse>(['Image', 'RentCivit', 'Rent', 'Sell']);
/** A file of this `type` is a model's weights; a VAE, a config or training data is not (a file with no `type` is taken). */
const WEIGHTS_TYPE = 'Model';

/** The first parse of each item of `items` that `schema` takes; the broken ones are dropped. */
const parsedItems = <T extends z.ZodType>(schema: T, items: readonly unknown[]): z.output<T>[] =>
  items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });

function fileOf(file: z.output<typeof FileSchema>): CivitaiFileRaw | undefined {
  if (file.type !== undefined && file.type !== WEIGHTS_TYPE) {
    return undefined;
  }
  return {
    name: file.name,
    sizeKB: file.sizeKB,
    primary: file.primary === true,
    ...(file.metadata?.format == null ? {} : { format: file.metadata.format }),
    sha256: file.hashes?.SHA256 ?? undefined,
  };
}

function imageOf(image: z.output<typeof ImageSchema>): CivitaiImageRaw | undefined {
  // a video is no picture (it is served as a picture of the same host)
  if (image.type !== undefined && image.type !== 'image') {
    return undefined;
  }
  return {
    url: image.url,
    ...(image.nsfwLevel === undefined ? {} : { nsfwLevel: image.nsfwLevel }),
    ...(image.meta?.prompt == null ? {} : { prompt: image.meta.prompt }),
  };
}

/** A version in early access or not public: its file cannot be had with a free key. */
function isEarlyAccess(version: z.output<typeof VersionSchema>, now: number): boolean {
  const ends =
    version.earlyAccessEndsAt == null ? Number.NaN : Date.parse(version.earlyAccessEndsAt);
  return (
    (version.availability != null && version.availability !== 'Public') ||
    (!Number.isNaN(ends) && ends > now)
  );
}

function versionOf(version: z.output<typeof VersionSchema>, now: number): CivitaiVersionRaw {
  return {
    id: version.id,
    baseModel: version.baseModel,
    trainedWords: version.trainedWords.map((word) => word.trim()).filter((word) => word !== ''),
    files: parsedItems(FileSchema, version.files).flatMap((file) => fileOf(file) ?? []),
    images: parsedItems(ImageSchema, version.images).flatMap((image) => imageOf(image) ?? []),
    earlyAccess: isEarlyAccess(version, now),
  };
}

/** `allowCommercialUse` as the uses the studio knows: a list, or the older text `{Image,RentCivit}`. */
function commercialOf(
  value: string | readonly string[] | null | undefined,
): CivitaiCommercialUse[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  const names = typeof value === 'string' ? value.replaceAll(/[{}\s]/g, '').split(',') : value;
  return names.filter((name): name is CivitaiCommercialUse =>
    COMMERCIAL_USES.has(name as CivitaiCommercialUse),
  );
}

/** The oldest and the newest publishing time of the versions, as the model's creation and update times. */
function datesOf(versions: readonly z.output<typeof VersionSchema>[]): {
  createdAt?: string;
  updatedAt?: string;
} {
  const times = versions
    .flatMap((version) => (version.publishedAt == null ? [] : [version.publishedAt]))
    .filter((text) => !Number.isNaN(Date.parse(text)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const [oldest, newest] = [times[0], times.at(-1)];
  return {
    ...(oldest === undefined ? {} : { createdAt: oldest }),
    ...(newest === undefined ? {} : { updatedAt: newest }),
  };
}

/**
 * One Civitai model (a list item or `GET /models/{id}`) as core's raw shape, or `undefined` when it is not one (no id, not a LoRA kind). A
 * version that cannot be read is dropped; the order of versions is Civitai's (newest first). `now` is epoch ms, for a version whose early access
 * has not ended.
 */
export function modelFromJson(item: unknown, now: number): CivitaiModelRaw | undefined {
  const parsed = ModelSchema.safeParse(item);
  if (!parsed.success || (parsed.data.type !== undefined && !LORA_TYPES.has(parsed.data.type))) {
    return undefined;
  }
  const model = parsed.data;
  const versions = parsedItems(VersionSchema, model.modelVersions);
  const commercial = commercialOf(model.allowCommercialUse);
  return {
    id: model.id,
    name: model.name,
    ...(model.creator?.username == null ? {} : { creator: model.creator.username }),
    ...(model.description == null ? {} : { description: model.description }),
    nsfw: model.nsfw,
    downloads: model.stats?.downloadCount ?? 0,
    likes: model.stats?.thumbsUpCount ?? 0,
    ...datesOf(versions),
    ...(commercial === undefined ? {} : { commercial }),
    versions: versions.map((version) => versionOf(version, now)),
  };
}

/** The `nextCursor` of a list answer's `metadata`, or `undefined` when it has none (the last page). */
export function nextCursorOf(body: unknown): string | undefined {
  const parsed = z
    .object({ metadata: z.object({ nextCursor: z.union([z.string(), z.number()]).nullish() }) })
    .safeParse(body);
  const cursor = parsed.success ? parsed.data.metadata.nextCursor : undefined;
  return cursor === undefined || cursor === null || cursor === '' ? undefined : String(cursor);
}

/** The `items` of a list answer, or `undefined` when the body is no list. */
export function itemsOf(body: unknown): unknown[] | undefined {
  const parsed = z.object({ items: z.array(z.unknown()) }).safeParse(body);
  return parsed.success ? parsed.data.items : undefined;
}
