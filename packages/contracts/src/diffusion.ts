import { z } from 'zod';

import {
  ALL_NEEDS_FIELD,
  FacetsScopeShape,
  MEMORY_FILTER_DEFAULT,
  MEMORY_FILTER_IDS,
  allNeedsField,
  filtersSchema,
} from './catalog-filter.ts';
import { DocSchema, HubImagePathSchema } from './doc.ts';
import { BytesSchema, FileBytesSchema } from './download.ts';
import { FitTierSchema } from './fit.ts';
import { DiffusionLocalSchema, LOCAL_PARTS, LocalFolderSchema } from './local-model.ts';
import { LicenseCommercialSchema, ModeNameSchema, ModelIdSchema } from './manifest.ts';
import { CATALOG_SOURCES } from './manifest-catalog.ts';
import { ModelParamsSchema } from './model-params.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';
import { PROVIDER_FIELD, ProviderSchema } from './provider.ts';
import { SourceKeyNameSchema } from './source-keys.ts';
import {
  HubFetchStateSchema,
  HUB_ADULT_MODES,
  HUB_README_MAX,
  HubImageSchema,
  HubPageInputShape,
  HubPageResultShape,
} from './lora-hub.ts';

import type { FilterFieldDef } from './catalog-filter.ts';

// The «Дифузія» catalog: the diffusion models the
// studio can download and run, listed with how they fit this PC. It is the hub's third catalog and speaks the same page and filter
// shapes. Every name starts with `Diffusion`.

const Megabytes = z.int().nonnegative();

/**
 * The filter fields of the «Дифузія» catalog, in the order the popover lists them: `memory` (the chosen files' fit, single,
 * default VRAM + RAM), `adult` (the 18+ switch of the Hugging Face repos the community marked, single, default `hide`: no other row is
 * marked), `maker` (`catalog.maker`), `license` (`license.commercial`: `yes | no | restricted | outputs | unknown`) and
 * `size` (the `catalog.params` class, {@link SIZE_CLASSES}) and `provider` (where the row comes from, `PROVIDERS`); the last four are multi.
 */
export const DIFFUSION_FIELDS = [
  { id: 'memory', kind: 'single', options: MEMORY_FILTER_IDS, default: MEMORY_FILTER_DEFAULT },
  { id: 'adult', kind: 'single', options: HUB_ADULT_MODES, default: 'hide' },
  { id: 'maker', kind: 'multi' },
  { id: 'license', kind: 'multi' },
  { id: 'size', kind: 'multi' },
  PROVIDER_FIELD,
] as const satisfies readonly FilterFieldDef[];

/** The `filters` of the «Дифузія» catalog: a strict record over {@link DIFFUSION_FIELDS}. */
export const DiffusionFiltersSchema = filtersSchema(DIFFUSION_FIELDS);

/**
 * How `models.catalog` orders its rows: `popular` is the catalog's own rank (small first), `new` the newest date first and
 * `recommended` puts the rows that fit this PC first (the GPU alone, then with RAM's help), each group in the catalog's rank.
 */
export const DIFFUSION_SORTS = ['popular', 'new', 'recommended'] as const;
/** How `models.catalog` orders its rows. */
export const DiffusionSortSchema = z.enum(DIFFUSION_SORTS);
/** How `models.catalog` orders its rows. */
export type DiffusionSort = z.infer<typeof DiffusionSortSchema>;

/** How many of the chosen files are on this PC: `downloading` while some wait or run in the queue and the set is not whole. */
export const DIFFUSION_INSTALLED_STATES = ['none', 'partial', 'complete', 'downloading'] as const;

/** The sources of a row: a manifest's own, `hub` among them (a Hugging Face repo the list found, and the model it makes once a file of it is installed). */
export const DIFFUSION_ROW_SOURCES = CATALOG_SOURCES;

/**
 * How the studio reads a Hugging Face repo: `pending` (listed, its files and headers not read yet), `runs` (a file of it runs on a
 * family's graph or the generic one), `choose` (a file's family is not read: the user may choose one), `refused` (nothing in it
 * runs; the row's `unbuilt` says why) and `gated` (the repo needs a token the studio has not stored: its files are not read).
 */
export const DIFFUSION_HUB_STATES = ['pending', 'runs', 'choose', 'refused', 'gated'] as const;
/** How the studio reads a Hugging Face repo. */
export const DiffusionHubStateSchema = z.enum(DIFFUSION_HUB_STATES);
/** How the studio reads a Hugging Face repo. */
export type DiffusionHubState = z.infer<typeof DiffusionHubStateSchema>;

/**
 * What a repo or a file of it cannot be: a `part` of a model (a text encoder, a VAE, a ControlNet), a `format` the engine does not read,
 * a family the `engine` waits for, a repo made of `diffusers` folders only, or a repo with no model `file` of a size and a hash.
 */
export const DiffusionHubRefusalSchema = z.enum(['part', 'format', 'engine', 'diffusers', 'file']);
/** What a repo or a file of it cannot be. */
export type DiffusionHubRefusal = z.infer<typeof DiffusionHubRefusalSchema>;

/**
 * The codes of a reason a row cannot run: a template that is not a model yet (`engine-update` to `ambiguous-repo`), a file of his own
 * (`hashing` to `similar`) and a repo (`diffusers`, `no-file`).
 */
export const DIFFUSION_CAUSE_CODES = [
  'engine-update',
  'shape',
  'two-samplers',
  'no-text',
  'no-sampler',
  'gated',
  'file-missing',
  'no-hash',
  'foreign-url',
  'ambiguous-repo',
  'hashing',
  'unread',
  'bare-in-checkpoints',
  'half',
  'format',
  'shard',
  'lora',
  'foreign',
  'part',
  'needs-parts',
  'two-folders',
  'unreadable',
  'similar',
  'diffusers',
  'no-file',
] as const;
/** The code of a reason a row cannot run. */
export const DiffusionCauseCodeSchema = z.enum(DIFFUSION_CAUSE_CODES);
/** The code of a reason a row cannot run. */
export type DiffusionCauseCode = z.infer<typeof DiffusionCauseCodeSchema>;

/**
 * Why a row cannot run, as a code the client words: `node` goes with `engine-update` and `shape` (the template's class, when it is fit to
 * show), `part` with `part` (what the file holds alone), `label` with `similar` (the family's own name, data). The text beside it
 * (`unbuilt`, `reason`) says the same for an agent.
 */
export const DiffusionCauseSchema = z.object({
  /** A code this build does not know (a newer studio) reads as `shape`, so an older client keeps the row. */
  code: DiffusionCauseCodeSchema.catch('shape'),
  node: z.string().min(1).optional(),
  part: z.enum(LOCAL_PARTS).optional(),
  label: z.string().min(1).optional(),
});
/** Why a row cannot run. */
export type DiffusionCause = z.infer<typeof DiffusionCauseSchema>;

/**
 * What a row says of a Hugging Face repo (`source` `hub`): the `repo`, how it is read (`state`), the file the row stands for
 * (`file`, its path in the repo, and the `folder` its loader reads it from) and how many files of the repo run. The verdict fields are those of
 * a file of his own (`DiffusionLocalSchema`): the `family` the file runs on and how it was settled, the `candidates` a choice may offer, the
 * `similar` entry and `labels`. `refusal` kinds the reason of a repo that cannot run. A repo of the list carries no «не перевірено» mark (only a file of his own does, until its first frame); `adult` is set by the community's 18+ tags; `needsKey` names the token a gated repo asks.
 */
export const DiffusionHubSchema = z.object({
  repo: HfRepoIdSchema,
  /** The commit the verdict was read at: `models.install` names it, and a repo that moved on is refused as `stale`. */
  revision: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
  state: DiffusionHubStateSchema,
  file: z.string().min(1).optional(),
  folder: LocalFolderSchema.optional(),
  runnable: z.int().nonnegative(),
  family: z.string().min(1).optional(),
  familyFrom: DiffusionLocalSchema.shape.familyFrom.optional(),
  candidates: z.array(z.string().min(1)).optional(),
  similar: z.string().min(1).optional(),
  architecture: z.string().optional(),
  refusal: DiffusionHubRefusalSchema.optional(),
  labels: z.record(z.string(), z.string()).optional(),
  adult: z.literal(true).optional(),
  needsKey: SourceKeyNameSchema.optional(),
  keyLocked: z.literal(true).optional(),
  likes: z.int().nonnegative(),
  downloads: z.int().nonnegative(),
});
/** What a row says of a Hugging Face repo. */
export type DiffusionHub = z.infer<typeof DiffusionHubSchema>;

/**
 * One row of the catalog. `bytes` is the size of the chosen set of files and `missingBytes` what of it is not on this PC;
 * `fit` and `needMb` judge that set (`fit` is `unknown` without a GPU reading); `installed` says how much of it is here (judged
 * by file name and size, never by hash); `thumb` is the committed thumbnail, served by `/hub/images/<key>`.
 */
export const DiffusionEntrySchema = z.object({
  id: ModelIdSchema,
  label: z.string().min(1),
  maker: z.string().min(1),
  /** The parameter count as the catalog writes it («12B»). */
  params: z.string().min(1).optional(),
  modes: z.array(ModeNameSchema),
  license: z.object({
    /** The licence as the card names it; absent when nobody has read one (the SPA words that). */
    name: z.string().min(1).optional(),
    commercial: LicenseCommercialSchema,
    /** The page the licence is read on, when the manifest names one. */
    url: z.url().optional(),
  }),
  /** The studio's pick for this PC: the first row, in the catalog's rank, whose chosen set fits the GPU (`fit` `full`); on one row at most, and on none without a GPU reading. */
  suggested: z.literal(true).optional(),
  /** The catalog's own mark on the model the first run offers first (`catalog.starter`); `suggested` goes to it where it can run here. */
  starter: z.literal(true).optional(),
  thumb: HubImagePathSchema.optional(),
  bytes: BytesSchema,
  missingBytes: BytesSchema,
  fit: FitTierSchema,
  needMb: Megabytes.optional(),
  installed: z.enum(DIFFUSION_INSTALLED_STATES),
  source: z.enum(DIFFUSION_ROW_SOURCES),
  /** Where the list that names the model comes from: `comfyui` for a template of the index, else the host of the model's files. */
  provider: ProviderSchema,
  rank: z.int().nonnegative(),
  date: z.string().optional(),
  /** The Hugging Face repo of the model card. */
  card: HfRepoIdSchema.optional(),
  /**
   * Set on a template the studio could not build into a model yet: the reason in plain words (Ukrainian). Such a row has no files
   * (`bytes` 0, `installed` `none`) and no install.
   */
  unbuilt: z.string().min(1).optional(),
  /** With `unbuilt`: the same reason as a code (absent on a row of an old store until the next refresh). */
  cause: DiffusionCauseSchema.optional(),
  /**
   * Set on a model file of the user's own (`source` `local`), runnable or not: the file, its folder, the family it runs on
   * and how that was settled. A file that cannot run has `unbuilt` too, with the reason, and its real `bytes`.
   */
  local: DiffusionLocalSchema.optional(),
  /**
   * Set on a model that is no index entry and no file of his own (`source` `hub`, a checkpoint installed from Hugging Face): `true` once a
   * finished frame was made with it here, `false` before (the mark «не перевірено»).
   */
  verified: z.boolean().optional(),
  /**
   * Set on a Hugging Face repo the list found (`source` `hub`, `provider` `huggingface`): how the studio reads it. A repo that cannot run has
   * `unbuilt` too, with the reason, and is listed only in a search.
   */
  hub: DiffusionHubSchema.optional(),
});
/** One row of the catalog. */
export type DiffusionEntry = z.infer<typeof DiffusionEntrySchema>;

/**
 * A wide search over the text-to-image repos of all of Hugging Face (3-60 characters). With it the list is what Hugging Face finds for the
 * text, each repo with its verdict, a repo that cannot run included (its row says why); without it the list is the studio's own, which
 * shows only what runs or can be chosen.
 */
const DiffusionSearchSchema = z.string().trim().min(3).max(60).optional();

/**
 * Input of `models.catalog`: ordered by `sort` (default `popular`), cut by `filters` over
 * {@link DIFFUSION_FIELDS} (default `{}`: the memory select reads its default), kept to the installed rows by `installed`, narrowed by `narrow` (a text the name, id,
 * maker or size holds, case and accents folded), asked of all of Hugging Face by `search` and answered in pages (`cursor`, `limit`; see `HubPageInputShape`).
 */
export const DiffusionCatalogInputSchema = z.strictObject({
  search: DiffusionSearchSchema,
  sort: DiffusionSortSchema.default('popular'),
  filters: DiffusionFiltersSchema.default({}),
  /** Only the rows with a chosen file on this PC, the set whole or not («Лише встановлені»); default off. */
  installed: z.boolean().default(false),
  ...HubPageInputShape,
});
/** Input of `models.catalog` (the side a client writes). */
export type DiffusionCatalogInput = z.input<typeof DiffusionCatalogInputSchema>;
/** Input of `models.catalog` as the use case reads it, with the defaults filled in. */
export type DiffusionCatalogQuery = z.output<typeof DiffusionCatalogInputSchema>;

/**
 * The answer of `models.catalog`: ONE page of rows, with `total` and `next` (`HubPageResultShape`), the GPU's total memory the
 * fit was judged against (`null` with no reading: every `fit` is then `unknown`), the PC's RAM and the pinned template version.
 * Here `total` counts the rows that can be used and every Hugging Face repo found: the rows of templates the studio cannot build yet (`unbuilt`) are listed after
 * them but not counted. `fetch` is how fresh the list of Hugging Face repos is (absent where the studio has none to read).
 */
export const DiffusionCatalogSchema = z.object({
  gpu: z.object({ totalMb: Megabytes }).nullable(),
  ramMb: Megabytes.nullable(),
  templates: z.object({ version: z.string().min(1) }),
  fetch: HubFetchStateSchema.optional(),
  items: z.array(DiffusionEntrySchema),
  ...HubPageResultShape,
});
/** The answer of `models.catalog`. */
export type DiffusionCatalog = z.infer<typeof DiffusionCatalogSchema>;

/**
 * Input of `models.catalogFacets`: the list input without paging or sort (`filters`, `narrow`) plus the scope of
 * `FacetsScopeShape` (`field`, `all: true`). The answer is a `Facet[]` in the order of {@link DIFFUSION_FIELDS}; without a GPU
 * reading it leaves the `memory` facet out.
 */
export const DiffusionFacetsInputSchema = z
  .strictObject({
    search: DiffusionSearchSchema,
    filters: DiffusionFiltersSchema.default({}),
    /** As in `models.catalog`: the counts follow the installed-only choice. */
    installed: z.boolean().default(false),
    narrow: HubPageInputShape.narrow,
    ...FacetsScopeShape,
  })
  .refine(allNeedsField, ALL_NEEDS_FIELD);
/** Input of `models.catalogFacets` (the side a client writes). */
export type DiffusionFacetsInput = z.input<typeof DiffusionFacetsInputSchema>;
/** Input of `models.catalogFacets` as the use case reads it. */
export type DiffusionFacetsQuery = z.output<typeof DiffusionFacetsInputSchema>;

/**
 * Input of `models.detail`: the model's `id`; for a Hugging Face repo also its `repo` (the row's `hub.repo`), which the studio checks against
 * the id, so a repo only a search found is opened without the search that listed it.
 */
export const DiffusionDetailInputSchema = z.strictObject({
  id: ModelIdSchema,
  repo: HfRepoIdSchema.optional(),
});
/** Input of `models.detail`. */
export type DiffusionDetailInput = z.infer<typeof DiffusionDetailInputSchema>;

/**
 * One file of a Hugging Face repo on its page: its path, size and how the studio reads it — `runs` (its family or the generic graph),
 * `choose` (its family is not read), `refused` (`reason` says why; `refusal` kinds it) or `pending` (its header is not read yet);
 * `chosen` marks the file the row stands for, `family` the entry it runs on and `fit` and `needMb` how a file that runs fits this PC.
 */
export const DiffusionHubFileSchema = z.object({
  path: z.string().min(1),
  bytes: FileBytesSchema,
  state: z.enum(['runs', 'choose', 'refused', 'pending']),
  reason: z.string().min(1).optional(),
  /** With `reason`: the same reason as a code. */
  cause: DiffusionCauseSchema.optional(),
  refusal: DiffusionHubRefusalSchema.optional(),
  family: z.string().min(1).optional(),
  chosen: z.literal(true).optional(),
  fit: FitTierSchema.optional(),
  needMb: Megabytes.optional(),
});
/** One file of a Hugging Face repo on its page. */
export type DiffusionHubFile = z.infer<typeof DiffusionHubFileSchema>;

/**
 * The answer of `models.detail`: the row, the catalog's `description`, the card's README (≤ {@link HUB_README_MAX} characters, `''` = none), the `document` the page draws (the description, then the README) and
 * its pictures (`/hub/images/<key>`; the committed `thumb` of the row comes first in the strip), how fresh the card data is
 * (offline: the row alone), and the model's parameters at three levels: `recommended` (the manifest's), `overrides` (the user's
 * departures) and `effective` (the two merged). A Hugging Face repo (`hub`) adds its `hubFiles`, the model files outside Diffusers folders
 * largest first, and `familyLicense`, the licence of the family its chosen file runs on (a finetune inherits it).
 */
export const DiffusionDetailSchema = DiffusionEntrySchema.extend({
  description: z.string().min(1),
  readme: z.string().max(HUB_README_MAX),
  document: DocSchema,
  images: z.array(HubImageSchema),
  fetch: HubFetchStateSchema,
  hubFiles: z.array(DiffusionHubFileSchema).optional(),
  familyLicense: DiffusionEntrySchema.shape.license.optional(),
  /** The GPU's total memory the fit was judged against; null with no reading. */
  gpu: z.object({ totalMb: Megabytes }).nullable(),
  /** The PC's RAM in MiB the fit was judged with; null with no reading. */
  ramMb: Megabytes.nullable(),
  recommended: ModelParamsSchema,
  overrides: ModelParamsSchema,
  effective: ModelParamsSchema,
});
/** The answer of `models.detail`. */
export type DiffusionDetail = z.infer<typeof DiffusionDetailSchema>;

// The record of an installed Hugging Face checkpoint and `models.install` belong to this catalog's contract.
export * from './hub-install.ts';
