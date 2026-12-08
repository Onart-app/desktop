import { z } from 'zod';

import {
  ALL_NEEDS_FIELD,
  allNeedsField,
  FacetsScopeShape,
  filtersSchema,
} from './catalog-filter.ts';
import { DocSchema, HubImagePathSchema } from './doc.ts';
import { DOWNLOAD_EVENT_FIELDS, DownloadRunSchema, FileBytesSchema } from './download.ts';
import { Sha256Schema, TimestampSchema } from './ids.ts';
import {
  HubFetchStateSchema,
  HubFileStateSchema,
  HubImageSchema,
  HubPageInputShape,
  HubPageResultShape,
} from './lora-hub.ts';
import { LicenseCommercialSchema, ModelIdSchema } from './manifest.ts';
import { DeleteForGoodSchema } from './model-delete.ts';
import { PROVIDER_FIELD, ProviderSchema } from './provider.ts';
import { SourceKeyNameSchema } from './source-keys.ts';

import type { FilterFieldDef } from './catalog-filter.ts';

// The «Допоміжні моделі» catalog: the upscalers, the restorers (×1 cleaners), the cut-out models and
// the preview decoders the studio runs beside its main models. A configuration of the hub kit (`add-hub-catalog`): one list, kinds as
// section heads, rows from three sources and the folders; the pick of each kind is a setting (`settings.helpers`), never a card's act.

/** The kinds of helper model, short lists first: what a row is for decides its folder, its runner and who reads its pick. */
export const HELPER_KINDS = ['preview-decoder', 'cutout', 'restorer', 'upscaler'] as const;
/** A kind of helper model. */
export const HelperKindSchema = z.enum(HELPER_KINDS);
/** A kind of helper model. */
export type HelperKind = z.infer<typeof HelperKindSchema>;

/**
 * The kinds the studio has no model of its own for (no crown): with nothing picked, the first installed row of the list runs, so the
 * cell and a press read one answer.
 */
export const HELPER_KINDS_WITHOUT_DEFAULT: readonly HelperKind[] = ['restorer'];

/**
 * What runs a row's file: `upscale` is the stock `UpscaleModelLoader` (spandrel); `birefnet` is the stock
 * `LoadBackgroundRemovalModel`; `inspyrenet` is our `OnartCutout`; `nobg` is our `OnartNobgCutout` (a BiRefNet variant the
 * stock loader refuses, ported into the node pack); `seedvr2` is the engine's own SeedVR2 nodes over a diffusion model and its VAE (two
 * files of two folders); `previewer` is the engine's own `get_previewer`, by name.
 */
export const HELPER_RUNNERS = [
  'upscale',
  'birefnet',
  'inspyrenet',
  'nobg',
  'seedvr2',
  'previewer',
] as const;
/** The architecture a cut-out file has when `nobg` runs it: the BiRefNet variant of the nobg library (what a seed entry or a list says). */
export const NOBG_ARCHITECTURE = 'nobg-birefnet';
/** What runs a helper model's file. */
export const HelperRunnerSchema = z.enum(HELPER_RUNNERS);
/** What runs a helper model's file. */
export type HelperRunner = z.infer<typeof HelperRunnerSchema>;

/**
 * Why a row has no «Встановити» or no run, in the words of a code (the SPA words each; never shown raw): `engine-unreadable` (the
 * engine cannot read the architecture or the file: `detail` names it), `no-direct-file` (no GitHub or Hugging Face file with a hash:
 * the page is the way, and a file fetched by hand is picked up), `not-a-model` (a Hugging Face file of the folder's kind whose header
 * is not one: a BiRefNet file that is not the stock architecture), `subfolder` (an InSPyReNet checkpoint below the folder's top: the
 * cut-out node finds its checkpoint by name at the folder's top, never by path, so this file can neither run nor be picked).
 */
export const HELPER_REASONS = [
  'engine-unreadable',
  'no-direct-file',
  'not-a-model',
  'subfolder',
] as const;
/** Why a row cannot be installed or run. */
export const HelperReasonSchema = z.enum(HELPER_REASONS);
/** Why a row cannot be installed or run. */
export type HelperReason = z.infer<typeof HelperReasonSchema>;

/** Where a row's facts come from: the studio's seed, a source it lists at run time, or the folder alone (`local`: a file nothing knows). */
export const HELPER_SOURCES = ['seed', 'openmodeldb', 'huggingface', 'github', 'local'] as const;
/** Where a row's facts come from. */
export const HelperSourceSchema = z.enum(HELPER_SOURCES);
/** Where a row's facts come from. */
export type HelperSource = z.infer<typeof HelperSourceSchema>;

/** A row's id: its kind and the file, `<kind>:<path under the kind's folder>` (`/` between segments, no `.` or `..` segment). */
export const HelperIdSchema = z
  .string()
  .regex(
    new RegExp(
      String.raw`^(?:${HELPER_KINDS.join('|')}):(?!.*(?:^|[:/\\])\.{1,2}(?:[/\\]|$))[^\\\s][^\\]*$`,
    ),
  );
/** A row's id. */
export type HelperId = z.infer<typeof HelperIdSchema>;

/** The id of the row of `file` (the path under the kind's folder, `/` between segments). */
export const helperIdOf = (kind: HelperKind, file: string): HelperId =>
  HelperIdSchema.parse(`${kind}:${file}`);

/** The kind and the file a row id names. */
export function parseHelperId(id: string): { kind: HelperKind; file: string } {
  const parsed = HelperIdSchema.parse(id);
  const at = parsed.indexOf(':');
  return { kind: HelperKindSchema.parse(parsed.slice(0, at)), file: parsed.slice(at + 1) };
}

/**
 * A file a helper row needs beside its primary one (SeedVR2's VAE): the role the runner names it by, the folder under a model root it
 * is read from, its name there, and its pinned size and sha256.
 */
export const HelperCompanionSchema = z.object({
  role: z.string().min(1),
  folder: z.string().min(1),
  file: z.string().min(1),
  bytes: FileBytesSchema,
  sha256: Sha256Schema,
});
/** A file a helper row needs beside its primary one. */
export type HelperCompanion = z.infer<typeof HelperCompanionSchema>;

/**
 * One row of the catalog. `file` is the name the weights have (or will have) in the primary folder of the row's runner (the kind's
 * folder for a runner of one file); `state` is where that file stands
 * on this PC (`present` with `byHand` for a file the studio did not download, which only his own delete removes). `crown` marks the one row of
 * its kind the studio would pick on a clean PC (a mark, never a choice); `removable` says a file of it is on disk where a delete may take it (not on a read-only drive).
 * No fit mark: nothing measures a helper model.
 */
export const HelperRowSchema = z.object({
  id: HelperIdSchema,
  kind: HelperKindSchema,
  name: z.string().min(1),
  file: z.string().min(1),
  runner: HelperRunnerSchema,
  author: z.string().min(1).optional(),
  /** The licence as the source writes it (an SPDX code, mostly). */
  license: z.string().min(1).optional(),
  /** What the licence allows, judged by the studio from its code. */
  licenseClass: LicenseCommercialSchema.optional(),
  /** An upscaler's own scale (2, 4, 8 …), or 1 for a restorer, which keeps the frame's size. */
  scale: z.int().positive().optional(),
  architecture: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)),
  date: TimestampSchema.optional(),
  /** The size of the row's files together (the primary and its companions). */
  bytes: FileBytesSchema.optional(),
  /** The sha256 of the primary file. */
  sha256: Sha256Schema.optional(),
  /** The files beside the primary one, each pinned; absent on a row of one file. */
  companions: z.array(HelperCompanionSchema).optional(),
  /**
   * The roles whose file is not placed while another file of the row is: the state reads `missing` and a press names these. Absent
   * when every file is placed or none is.
   */
  absent: z.array(z.string().min(1)).optional(),
  source: HelperSourceSchema,
  /** Where the list that names the row comes from (a seed row takes its page's host); the SPA draws its logo and filters by it. */
  provider: ProviderSchema,
  /** The page of the model (OpenModelDB, Hugging Face, GitHub): where «Відкрити сторінку» goes. */
  page: z.url().optional(),
  /** `/hub/images/<32 hex>`: the result of the model's first before-and-after pair (else its first single picture); the card asks for `?w=256`. Absent: the kind's icon. */
  thumb: HubImagePathSchema.optional(),
  state: HubFileStateSchema,
  crown: z.boolean(),
  /**
   * The studio recommends this row: the crown icon on its card. The crown's own row is always advised; a kind may advise more rows
   * than the one that runs with no pick (the upscalers' pair, the cut-outs' pair), so `crown` stays the one default of the kind.
   */
  advised: z.boolean(),
  removable: z.boolean(),
  /**
   * The working room in MiB the queue's gate asks for beyond the weights while a job runs on this file (InSPyReNet's 3072); absent: the
   * default room, until a measure says more. A procedure job stores it, so a queued job keeps it.
   */
  activationMb: z.int().positive().optional(),
  /** The row's file needs a token of this source and none is stored (a gated Hugging Face repo): the key row shows. Absent otherwise. */
  needsKey: SourceKeyNameSchema.optional(),
  /** The download stands locked until the user stores the token (a gated Hugging Face repo with none stored). Absent otherwise. */
  keyLocked: z.literal(true).optional(),
  /** Why the row cannot be installed or run; absent when it can. */
  reason: HelperReasonSchema.optional(),
  /** What the reason is about: the architecture the engine lacks, the variant that does not load. */
  detail: z.string().min(1).optional(),
  /**
   * A preview decoder's fit (only a `preview-decoder` row has it): the installed image models whose engine decoder name this file serves
   * (the file's name starts with it), in the models' order; empty when none is installed or none has a known answer yet.
   */
  fits: z.array(z.strictObject({ id: ModelIdSchema, name: z.string().min(1) })).optional(),
  /** A preview decoder's family in words (`SDXL`, `FLUX`), shown when `fits` is empty; absent for a file no engine name is known to want. */
  family: z.string().min(1).optional(),
});
/** One row of the catalog. */
export type HelperRow = z.infer<typeof HelperRowSchema>;

/** How `helpers.list` orders the rows inside a kind: the studio's order (crown, installed, permissive), by name, newest or biggest. */
export const HELPER_SORTS = ['recommended', 'name', 'new', 'size'] as const;
/** How `helpers.list` orders the rows inside a kind. */
export const HelperSortSchema = z.enum(HELPER_SORTS);
/** How `helpers.list` orders the rows inside a kind. */
export type HelperSort = z.infer<typeof HelperSortSchema>;

/** The value of the `for` filter that means «fits any installed image model»; every other value of it is a model id. */
export const HELPER_FOR_ANY = '*';

/**
 * The filter fields of the catalog, in the order the popover lists them; all are multi: the kind, the licence class
 * (`yes`, `no`, `restricted`, `outputs`, `unknown`), the scale (`×4`), the architecture, a tag, the provider and `for` (a preview
 * decoder's fit: {@link HELPER_FOR_ANY} or an installed model's id, the counts of each; a row that is no decoder has none, so a
 * chosen value narrows the list to the decoders that fit).
 */
export const HELPER_FIELDS = [
  { id: 'kind', kind: 'multi' },
  { id: 'license', kind: 'multi' },
  { id: 'scale', kind: 'multi' },
  { id: 'architecture', kind: 'multi' },
  { id: 'tag', kind: 'multi' },
  PROVIDER_FIELD,
  { id: 'for', kind: 'multi' },
] as const satisfies readonly FilterFieldDef[];

/** The `filters` of the catalog: a strict record over {@link HELPER_FIELDS}. */
export const HelperFiltersSchema = filtersSchema(HELPER_FIELDS);

/**
 * Input of `helpers.list`: ordered by `sort`, cut by `filters`, narrowed by `narrow` (the name, author or file) and answered in
 * pages (`HubPageInputShape`); `installed` keeps the rows with a file here («Лише встановлені»); `cached` reads the sources' lists as
 * the cache holds them, with no refresh and no network (the seed and the folders still count), so the answer never waits on a source: what
 * the pick cells ask, since they need the default and what is installed, not the catalog's reach.
 */
export const HelperListInputSchema = z.strictObject({
  sort: HelperSortSchema.default('recommended'),
  filters: HelperFiltersSchema.default({}),
  installed: z.boolean().default(false),
  cached: z.boolean().default(false),
  ...HubPageInputShape,
});
/** Input of `helpers.list` (the side a client writes). */
export type HelperListInput = z.input<typeof HelperListInputSchema>;
/** Input of `helpers.list` as the use case reads it. */
export type HelperListQuery = z.output<typeof HelperListInputSchema>;

/**
 * The answer of `helpers.list`: one page, kinds in the order of {@link HELPER_KINDS} (the SPA draws a head where the kind changes),
 * `fetch` the freshness of the lists behind it (`offline` and the last list kept when a source cannot be reached).
 */
export const HelperListSchema = z.object({
  fetch: HubFetchStateSchema,
  items: z.array(HelperRowSchema),
  ...HubPageResultShape,
});
/** The answer of `helpers.list`. */
export type HelperList = z.infer<typeof HelperListSchema>;

/** Input of `helpers.facets`: the list's `filters`, `installed` and `narrow`, and the scope of `FacetsScopeShape`. */
export const HelperFacetsInputSchema = z
  .strictObject({
    filters: HelperFiltersSchema.default({}),
    installed: z.boolean().default(false),
    narrow: HubPageInputShape.narrow,
    ...FacetsScopeShape,
  })
  .refine(allNeedsField, ALL_NEEDS_FIELD);
/** Input of `helpers.facets` (the side a client writes). */
export type HelperFacetsInput = z.input<typeof HelperFacetsInputSchema>;
/** Input of `helpers.facets` as the use case reads it. */
export type HelperFacetsQuery = z.output<typeof HelperFacetsInputSchema>;

/** Input of `helpers.detail`, `helpers.download`, `helpers.cancel` and `helpers.delete`: one row. */
export const HelperRowInputSchema = z.strictObject({ id: HelperIdSchema });
/** Input of the calls that name one row. */
export type HelperRowInput = z.infer<typeof HelperRowInputSchema>;

/** Input of `helpers.delete`: the row, and `forGood` as every delete of a model file takes it (`DeleteForGoodSchema`). */
export const HelperDeleteInputSchema = HelperRowInputSchema.extend({
  forGood: DeleteForGoodSchema,
});
/** Input of `helpers.delete`. */
export type HelperDeleteInput = z.infer<typeof HelperDeleteInputSchema>;

/** The most pictures a helper model's page carries: a source may list dozens, the studio keeps the first of them. */
export const HELPER_PICTURES_MAX = 6;

/**
 * One example of a model on its page: `after` is the picture, `before` the input it was made from when the source gives a pair (the viewer
 * then compares the two), `caption` what the source says of it. Both sides are served by `/hub/images/<key>`; the `original` addresses are
 * the studio's to fetch, never the SPA's.
 */
export const HelperPictureSchema = z.object({
  after: HubImageSchema,
  before: HubImageSchema.optional(),
  caption: z.string().min(1).max(300).optional(),
});
/** One example of a helper model. */
export type HelperPicture = z.infer<typeof HelperPictureSchema>;

/** The answer of `helpers.detail`: the row and the text its source wrote about it. A card never says whether it is the pick: the cell of its kind does. */
export const HelperDetailSchema = HelperRowSchema.extend({
  description: z.string().max(4000).optional(),
  /** The description as a document of blocks (what the page draws); empty when there is none. */
  document: DocSchema,
  /** The examples the source lists: the first {@link HELPER_PICTURES_MAX}, pairs and singles; empty when it lists none. */
  pictures: z.array(HelperPictureSchema).max(HELPER_PICTURES_MAX),
  fetch: HubFetchStateSchema,
});
/** The answer of `helpers.detail`. */
export type HelperDetail = z.infer<typeof HelperDetailSchema>;

/** The answer of `helpers.download`: the row as it stands (`present` when the file was here already, else `queued`). */
export const HelperDownloadResultSchema = z.object({ row: HelperRowSchema });
/** The answer of `helpers.download`. */
export type HelperDownloadResult = z.infer<typeof HelperDownloadResultSchema>;

/** Input of `helpers.cancel`: one row, or none for every queued and running helper download. */
export const HelperCancelInputSchema = z.strictObject({ id: HelperIdSchema.optional() });
/** Input of `helpers.cancel`. */
export type HelperCancelInput = z.infer<typeof HelperCancelInputSchema>;

/** The answer of `helpers.cancel`: the rows that were queued or running (empty: nothing was; idempotent). */
export const HelperCancelResultSchema = z.object({ cancelled: z.array(HelperIdSchema) });
/** The answer of `helpers.cancel`. */
export type HelperCancelResult = z.infer<typeof HelperCancelResultSchema>;

/** Input of `helpers.openFolder`: the kind whose folder opens in Explorer. */
export const HelperOpenFolderInputSchema = z.strictObject({ kind: HelperKindSchema });
/** Input of `helpers.openFolder`. */
export type HelperOpenFolderInput = z.infer<typeof HelperOpenFolderInputSchema>;

/** Data of a `helpers.download` event: one row's progress (throttled) and its end; `id` is the row, `name` the file. */
export const HelperDownloadEventSchema = z.object({
  id: HelperIdSchema,
  ...DOWNLOAD_EVENT_FIELDS,
  /** How far the whole download of the row is (every file of it), the one figure every surface says for it. */
  run: DownloadRunSchema,
});
/** Data of a `helpers.download` event. */
export type HelperDownloadEvent = z.infer<typeof HelperDownloadEventSchema>;

/** Data of a `helpers.hub` event: the lists or the folders changed (`list`: a source refreshed; `installed`: a file came, went or was put by hand). */
export const HelperHubChangedSchema = z.object({ what: z.enum(['list', 'installed']) });
/** Data of a `helpers.hub` event. */
export type HelperHubChanged = z.infer<typeof HelperHubChangedSchema>;

/** `settings.helpers.degrid`: «Авто» (the default: on for a generated frame of a latent model), «Завжди», «Ніколи». */
export const DEGRID_MODES = ['auto', 'on', 'off'] as const;
/** The degrid choice. */
export const DegridModeSchema = z.enum(DEGRID_MODES);
/** The degrid choice. */
export type DegridMode = z.infer<typeof DegridModeSchema>;

/**
 * The pick of each kind, as settings show it (`settings.get`): a file name relative to the kind's folder (as `llm.local.active` is an
 * installed id), absent while the kind runs its default; and the degrid choice, absent reads `auto`. A pick that names no file here
 * reads as the default. The server always fills `degrid`.
 */
export const HelpersSettingsSchema = z.strictObject({
  upscaler: z.string().min(1).optional(),
  cutout: z.string().min(1).optional(),
  restorer: z.string().min(1).optional(),
  degrid: DegridModeSchema.optional(),
});
/** The pick of each kind and the degrid choice. */
export type HelpersSettings = z.infer<typeof HelpersSettingsSchema>;

/** A change of the picks: a missing key stays; an empty `upscaler`, `cutout` or `restorer`, and `degrid: 'auto'`, forget the key (the default). The user's call only: `settings.set` refuses an agent that names `helpers`. */
export const HelpersSettingsPatchSchema = z.strictObject({
  upscaler: z.string().trim().max(260).optional(),
  cutout: z.string().trim().max(260).optional(),
  restorer: z.string().trim().max(260).optional(),
  degrid: DegridModeSchema.optional(),
});
/** A change of the picks. */
export type HelpersSettingsPatch = z.input<typeof HelpersSettingsPatchSchema>;

/**
 * The «Чіткі превʼю» row of «Локальний рушій»: `sharp` makes the live preview of a generation with the small decoder (a model file of
 * the studio's, `preview-decoder`) instead of the latent's linear map. It costs about +0.7 s and 100 MB of VRAM a frame, and the
 * picture is an approximation of the finished frame. Off by default; the engine reads it for every generation, so a change
 * applies to the next one, and a missing decoder file leaves the linear map.
 */
export const PreviewsSettingsSchema = z.strictObject({
  sharp: z.boolean(),
  /**
   * The decoder file the user picked (a name under `vae_approx`): absent is «Авто» (each model takes its own), «Вимкнено» is `sharp: false`.
   * It acts on the models whose decoder name the file serves; any other gets the plain preview, an unknown one runs as under «Авто».
   */
  decoder: z.string().min(1).optional(),
});
/** The «Чіткі превʼю» row. */
export type PreviewsSettings = z.infer<typeof PreviewsSettingsSchema>;

/** A change of the «Чіткі превʼю» row; a missing key stays as it is, an empty `decoder` forgets the pick («Авто»). */
export const PreviewsSettingsPatchSchema = z.strictObject({
  sharp: z.boolean().optional(),
  decoder: z.string().trim().max(260).optional(),
});
/** A change of the «Чіткі превʼю» row. */
export type PreviewsSettingsPatch = z.input<typeof PreviewsSettingsPatchSchema>;
