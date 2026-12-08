import { z } from 'zod';

import {
  ALL_NEEDS_FIELD,
  allNeedsField,
  FacetsScopeShape,
  filtersSchema,
} from './catalog-filter.ts';
import {
  BytesSchema,
  DOWNLOAD_EVENT_FIELDS,
  DOWNLOAD_PROGRESS,
  DownloadRunSchema,
  FileBytesSchema,
} from './download.ts';
import { DocSchema, HubImagePathSchema } from './doc.ts';
import { Sha256Schema, TimestampSchema } from './ids.ts';
import { LoraCompatibilitySchema } from './lora.ts';
import { LicenseCommercialSchema, ModelIdSchema } from './manifest.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';
import { PROVIDER_FIELD, ProviderSchema } from './provider.ts';
import { SourceKeyNameSchema } from './source-keys.ts';

import type { FilterFieldDef } from './catalog-filter.ts';

export { CIVITAI_BASES, civitaiBasesOf, HfRepoIdSchema } from './manifest-loras.ts';
export type { HfRepoId } from './manifest-loras.ts';

const Count = z.int().nonnegative();

/** The 40-hex commit a repo is pinned to. */
const RevisionSchema = z.string().regex(/^[0-9a-f]{40}$/);

/**
 * How fresh the data of a Hugging Face answer is: `fresh` (just fetched or
 * within the hour), `offline` (the network failed, the cache is shown), `rate-limited` (HF asked
 * us to wait until `retryAt`), `failed` (another error, the cache is shown). `fetchedAt` is the time of the data shown; absent
 * means there is no data.
 */
export const HubFetchStateSchema = z.object({
  state: z.enum(['fresh', 'offline', 'rate-limited', 'failed']),
  fetchedAt: TimestampSchema.optional(),
  retryAt: TimestampSchema.optional(),
});
/** How fresh the data of a Hugging Face answer is. */
export type HubFetchState = z.infer<typeof HubFetchStateSchema>;

/**
 * Whether a file fits the model, judged by its safetensors header before any byte is saved:
 * `unchecked` means the header has not been read yet.
 */
export const HubCompatibilitySchema = z.enum([
  'compatible',
  'incompatible',
  'unknown',
  'unchecked',
]);
/** Whether a file fits the model. */
export type HubCompatibility = z.infer<typeof HubCompatibilitySchema>;

/**
 * Where one LoRA file stands on this PC: `missing`; `queued`; `downloading` (with progress);
 * `present` with the catalog `name` the panel uses (and `byHand` when the user placed the file himself).
 */
export const HubFileStateSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('missing') }),
  z.object({ state: z.literal('queued') }),
  z.object({
    state: z.literal('downloading'),
    ...DOWNLOAD_PROGRESS,
  }),
  z.object({
    state: z.literal('present'),
    name: z.string().min(1),
    /** The file was placed by hand (the studio did not download it) and is the hub's file by its hash, or by its name and size. */
    byHand: z.literal(true).optional(),
  }),
]);
/** Where one LoRA file stands on this PC. */
export type HubFileState = z.infer<typeof HubFileStateSchema>;

/** One `.safetensors` file of a repo: its size, hash (the LFS sha256), fit verdict and local state. */
export const HubFileSchema = z.object({
  /** The path inside the repo. */
  path: z.string().min(1),
  bytes: FileBytesSchema,
  sha256: Sha256Schema,
  compatibility: HubCompatibilitySchema,
  /** Why it is incompatible or unrecognised; one human line. */
  reason: z.string().optional(),
  state: HubFileStateSchema,
});
/** One `.safetensors` file of a repo. */
export type HubFile = z.infer<typeof HubFileSchema>;

/**
 * What a LoRA file on this PC that the hub does not know (the user's own, or one whose repo is not in this model's list) says of
 * itself: the catalog `name` (what a request and `loras.setTriggerWords` call it), its size, how it fits the model, its trigger words
 * and the base model its header names, when it does.
 */
export const HubLocalSchema = z.object({
  name: z.string().min(1),
  sizeBytes: BytesSchema,
  compatibility: LoraCompatibilitySchema,
  triggerWords: z.array(z.string().min(1)),
  base: z.string().min(1).optional(),
});
/** What a LoRA file the hub does not know says of itself. */
export type HubLocal = z.infer<typeof HubLocalSchema>;

/**
 * One repo of the list. `files` is absent until the background fill has read the repo's detail. A row with `local` is no repo but a
 * file of the user's the hub does not know: its `repo` is `local/<file name>` (every character outside `[\w.-]` as `_`), its
 * `author` is `local`, it has no `files` and is always `installed`; `createdAt` and `lastModified` are the file's modification time.
 */
export const HubRepoSchema = z.object({
  repo: HfRepoIdSchema,
  author: z.string().min(1),
  name: z.string().min(1),
  likes: Count,
  downloads: Count,
  createdAt: TimestampSchema.optional(),
  lastModified: TimestampSchema.optional(),
  /** Where the list that names the repo comes from: `huggingface`, `civitai` (a repo `civitai/<model id>`, its file path `<version id>/<file name>`), or `local` for a file the hub does not know. */
  provider: ProviderSchema,
  /** The base model the source names for the repo (a Civitai model's newest offered version's `baseModel`); absent for a Hugging Face repo, whose files tell theirs by header. */
  base: z.string().min(1).optional(),
  /** `edit` for an image-to-image LoRA, else `image`. */
  kind: z.enum(['image', 'edit']),
  nsfw: z.boolean(),
  license: z.string().min(1).optional(),
  /** What the licence allows, judged by the studio from its code; absent with the licence. */
  licenseClass: LicenseCommercialSchema.optional(),
  /** `/hub/images/<32 hex>`: the repo's first picture; the SPA asks for `?w=256` in a row. */
  thumb: HubImagePathSchema.optional(),
  /** How many `.safetensors` files the repo lists. */
  fileCount: Count,
  files: z.array(HubFileSchema).optional(),
  /** How far the repo's download is (the studio's `run` over every file of it queued since it was last idle). Absent when none is in flight. */
  download: DownloadRunSchema.optional(),
  /** The repo's files need a key or token of this source and none is stored (every Civitai model, a gated Hugging Face repo): the key row shows. Absent otherwise. */
  needsKey: SourceKeyNameSchema.optional(),
  /** The download stands locked until the key is stored: a Civitai model that refused a download made without one, a gated Hugging Face repo with no token. Absent otherwise. */
  keyLocked: z.literal(true).optional(),
  /** Some file of the repo is present on this PC. */
  installed: z.boolean(),
  /** Present for a file the hub does not know. */
  local: HubLocalSchema.optional(),
});
/** One repo of the list. */
export type HubRepo = z.infer<typeof HubRepoSchema>;

/**
 * The fields every paged hub list answers beside its rows: `total` counts the rows that match over all pages, `next` is the
 * `cursor` that asks for the page after this one (null at the end). `llm.hubList` and `loras.hubList` spread it.
 */
export const HubPageResultShape = {
  total: Count,
  next: Count.nullable(),
  /** How many rows the filters keep out (the narrowing text aside): `total` of `total + hidden` shown. */
  hidden: Count,
};

/** The rows a paged hub list answers by default, and at most, in one page. */
export const HUB_PAGE = { default: 50, max: 100 } as const;

/**
 * The fields every paged hub list takes beside its own filters: `narrow` (a text the repo id holds, case and accents folded;
 * `''` narrows nothing), `cursor` (absent = the first page; the `next` of the page before) and `limit` (default 50, at most 100).
 */
export const HubPageInputShape = {
  narrow: z.string().trim().max(60).default(''),
  cursor: Count.optional(),
  limit: z.int().min(1).max(HUB_PAGE.max).default(HUB_PAGE.default),
};

/**
 * The answer of `loras.hubList`: ONE page of the repos for the model's hub bases, sorted, filtered by the 18+ switch and
 * narrowed on the backend, with `total` and `next` (see `HubPageResultShape`) and the freshness of the data. `sources` are the providers the
 * model's list draws on, in order (Hugging Face; Civitai where the model's family has a Civitai base name): the head offers the choice of source
 * among them. Absent: Hugging Face only.
 */
export const HubListSchema = z.object({
  fetch: HubFetchStateSchema,
  sources: z.array(ProviderSchema).optional(),
  items: z.array(HubRepoSchema),
  ...HubPageResultShape,
});
/** The answer of `loras.hubList`. */
export type HubList = z.infer<typeof HubListSchema>;

/**
 * A picture of a repo: the studio's path to it (`thumb`; bare = the original, `?w=` = a preview), the pinned
 * Hugging Face URL the studio fetches it from, and the prompt that made it.
 */
export const HubImageSchema = z.object({
  thumb: HubImagePathSchema,
  /** The commit-pinned Hugging Face URL. Only the studio loads it; the SPA never does (CSP `img-src 'self'`). */
  original: z.url(),
  prompt: z.string().min(1).optional(),
});
/** A picture of a repo. */
export type HubImage = z.infer<typeof HubImageSchema>;

/**
 * The most README characters a hub card carries: the text the studio keeps of a repo's card, shown whole (the page loads it on
 * scroll). One owner for the three catalogs' details and the cache behind them.
 */
export const HUB_README_MAX = 20_000;

/**
 * The answer of `loras.hubDetail`: the repo with its pinned `revision`, a plain-text README (≤ {@link HUB_README_MAX}
 * characters, `''` = none) and the same description as a `document` (what the page draws), every picture of the card, the
 * trigger words and where they came from, and every `.safetensors` file (always present).
 */
export const HubDetailSchema = HubRepoSchema.extend({
  revision: RevisionSchema,
  url: z.url(),
  licenseLink: z.url().optional(),
  readme: z.string().max(HUB_README_MAX),
  document: DocSchema,
  images: z.array(HubImageSchema),
  triggerWords: z.array(z.string().min(1)),
  triggerSource: z.enum(['card', 'readme', 'examples']).nullable(),
  files: z.array(HubFileSchema),
  fetch: HubFetchStateSchema,
});
/** The answer of `loras.hubDetail`. */
export type HubDetail = z.infer<typeof HubDetailSchema>;

/** How `loras.hubList` orders the list: by downloads, likes, creation or last change, the biggest and newest first. */
export const HUB_SORTS = ['popular', 'liked', 'new', 'updated'] as const;
/** How `loras.hubList` orders the list. */
export const HubSortSchema = z.enum(HUB_SORTS);
/** How `loras.hubList` orders the list. */
export type HubSort = z.infer<typeof HubSortSchema>;

/** What `loras.hubList` does with the repos the community marked 18+: `hide` leaves them out, `show` adds them, `only` lists them alone. */
export const HUB_ADULT_MODES = ['hide', 'show', 'only'] as const;
/** What `loras.hubList` does with the repos marked 18+. */
export const HubAdultModeSchema = z.enum(HUB_ADULT_MODES);
/** What `loras.hubList` does with the repos marked 18+. */
export type HubAdultMode = z.infer<typeof HubAdultModeSchema>;

/**
 * The filter fields of the «LoRA» catalog, in the order the popover lists them. `adult` is the 18+ switch
 * as a select (default `show`); `compat` (default `compatible`) hides the LoRAs whose every checked file the header says does not fit
 * the model (`unchecked` passes), `any` lists them too;
 * `author` (the id prefix), `base` (the base model, offered only when the model's manifest names more than one) and `license`
 * are multi; `triggers` is `has` for the repos with trigger words; `origin` is `own` for the files that did not come from Hugging Face (dropped into the folder by hand; default `any`); `provider` (`PROVIDERS`) is multi.
 */
export const LORA_FIELDS = [
  { id: 'adult', kind: 'single', options: HUB_ADULT_MODES, default: 'show' },
  { id: 'compat', kind: 'single', options: ['compatible', 'any'], default: 'compatible' },
  { id: 'author', kind: 'multi' },
  { id: 'base', kind: 'multi' },
  { id: 'license', kind: 'multi' },
  { id: 'triggers', kind: 'single', options: ['any', 'has'], default: 'any' },
  { id: 'origin', kind: 'single', options: ['any', 'own'], default: 'any' },
  PROVIDER_FIELD,
] as const satisfies readonly FilterFieldDef[];

/** The `filters` of the «LoRA» catalog: a strict record over {@link LORA_FIELDS}. */
export const LoraFiltersSchema = filtersSchema(LORA_FIELDS);

/**
 * A wide search over the LoRAs of all of Hugging Face (3-60 characters), whatever base model they name. Absent: the LoRAs of the
 * model's hub bases, or, for a model that names none, a search for its family's name.
 */
const HubSearchSchema = z.string().trim().min(3).max(60).optional();

/**
 * Input of `loras.hubList`: the model whose hub bases to list, ordered by `sort` (default `popular`), cut by `filters`
 * over {@link LORA_FIELDS} (default `{}`: every single field reads its default), narrowed by `narrow` and answered in pages (`cursor`,
 * `limit`, see `HubPageInputShape`).
 */
export const HubListInputSchema = z.strictObject({
  model: ModelIdSchema,
  search: HubSearchSchema,
  sort: HubSortSchema.default('popular'),
  filters: LoraFiltersSchema.default({}),
  /** Only the repos with a file on this PC («Лише встановлені»); default off. */
  installed: z.boolean().default(false),
  ...HubPageInputShape,
});
/** Input of `loras.hubList` (the side a client writes). */
export type HubListInput = z.input<typeof HubListInputSchema>;
/** Input of `loras.hubList` as the use case reads it, with the defaults filled in. */
export type HubListQuery = z.output<typeof HubListInputSchema>;

/**
 * Input of `loras.hubFacets`: the list input without paging or sort (`model`, `filters`, `narrow`) plus the scope of
 * `FacetsScopeShape` (`field`, `all: true`). The answer is a `Facet[]` in the order of {@link LORA_FIELDS}; a model with one hub base
 * has no `base` facet.
 */
export const HubFacetsInputSchema = z
  .strictObject({
    model: ModelIdSchema,
    search: HubSearchSchema,
    filters: LoraFiltersSchema.default({}),
    /** As in `loras.hubList`: the counts follow the installed-only choice. */
    installed: z.boolean().default(false),
    narrow: HubPageInputShape.narrow,
    ...FacetsScopeShape,
  })
  .refine(allNeedsField, ALL_NEEDS_FIELD);
/** Input of `loras.hubFacets` (the side a client writes). */
export type HubFacetsInput = z.input<typeof HubFacetsInputSchema>;
/** Input of `loras.hubFacets` as the use case reads it. */
export type HubFacetsQuery = z.output<typeof HubFacetsInputSchema>;

/** Input of `loras.hubDetail`. */
export const HubDetailInputSchema = z.strictObject({ model: ModelIdSchema, repo: HfRepoIdSchema });
/** Input of `loras.hubDetail`. */
export type HubDetailInput = z.infer<typeof HubDetailInputSchema>;

/** Input of `loras.download`: one file of a repo, for a model. */
export const LoraDownloadInputSchema = z.strictObject({
  model: ModelIdSchema,
  repo: HfRepoIdSchema,
  path: z.string().min(1),
});
/** Input of `loras.download`. */
export type LoraDownloadInput = z.infer<typeof LoraDownloadInputSchema>;

/** Output of `loras.download`: the file as it stands (`present` when it was here already, else `queued`). */
export const LoraDownloadResultSchema = z.object({ file: HubFileSchema });
/** Output of `loras.download`. */
export type LoraDownloadResult = z.infer<typeof LoraDownloadResultSchema>;

/** Input of `loras.cancelDownload`. */
export const LoraCancelInputSchema = z.strictObject({
  repo: HfRepoIdSchema,
  path: z.string().min(1),
});
/** Input of `loras.cancelDownload`. */
export type LoraCancelInput = z.infer<typeof LoraCancelInputSchema>;

/** Output of `loras.cancelDownload`: false when nothing of that file was queued or running (idempotent). */
export const LoraCancelResultSchema = z.object({ cancelled: z.boolean() });
/** Output of `loras.cancelDownload`. */
export type LoraCancelResult = z.infer<typeof LoraCancelResultSchema>;

/**
 * Data of a `loras.download` event: one LoRA file's progress (throttled) and its end. The fields of
 * `models.download` with `repo` / `path` in place of `target` / `role`; `name` is the catalog name
 * the file will have. `error` is there when the state is `failed`.
 */
export const LoraDownloadEventSchema = z.object({
  repo: HfRepoIdSchema,
  path: z.string().min(1),
  /** The adapter the file was queued for, as `models.downloads` tells it: a row made from the event can be queued again after a stop. */
  model: ModelIdSchema.optional(),
  ...DOWNLOAD_EVENT_FIELDS,
  /** How far the whole download of the repo is, the one figure every surface says for it. */
  run: DownloadRunSchema,
});
/** Data of a `loras.download` event. */
export type LoraDownloadEvent = z.infer<typeof LoraDownloadEventSchema>;

/** Data of a `loras.hub` event: the cached list or details of this model changed (throttled to one per 2 s). */
export const LoraHubChangedSchema = z.object({ model: ModelIdSchema });
/** Data of a `loras.hub` event. */
export type LoraHubChanged = z.infer<typeof LoraHubChangedSchema>;
