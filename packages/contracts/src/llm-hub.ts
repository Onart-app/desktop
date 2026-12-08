import { z } from 'zod';

import { DeviceSchema } from './adapter.ts';
import {
  ALL_NEEDS_FIELD,
  FacetsScopeShape,
  MEMORY_FILTER_DEFAULT,
  MEMORY_FILTER_IDS,
  allNeedsField,
  filtersSchema,
} from './catalog-filter.ts';
import { DocSchema } from './doc.ts';
import { BytesSchema, DownloadRunSchema, FileBytesSchema } from './download.ts';
import { FitTierSchema } from './fit.ts';
import { TimestampSchema } from './ids.ts';
import {
  HfRepoIdSchema,
  HubFetchStateSchema,
  HubPageInputShape,
  HubPageResultShape,
  HubFileStateSchema,
  HUB_README_MAX,
  HubImageSchema,
  LoraDownloadEventSchema,
} from './lora-hub.ts';
import { LicenseCommercialSchema } from './manifest.ts';
import { PROVIDER_FIELD, ProviderSchema } from './provider.ts';
import { SourceKeyNameSchema } from './source-keys.ts';
import { LlmContextSchema, LlmModelOverridesSchema, LlmSourceSchema } from './settings.ts';

import type { FilterFieldDef } from './catalog-filter.ts';

// The «LLM» catalog and the studio-run llama-server. It is LoRA's
// hub (`lora-hub.ts`) for GGUF models, so it reuses that file's `HubFetchState` and `HubFileState`; every name here
// starts with `Llm` or `Gguf` so `index.ts` can re-export the whole file. The 8 `images` of a card are 4.9's `HubImage`.

const Count = z.int().nonnegative();
const Megabytes = z.int().nonnegative();

/** The 40-hex commit a repo is pinned to. */
const RevisionSchema = z.string().regex(/^[0-9a-f]{40}$/);

// ---------------------------------------------------------------------------------------------------------------------
// What a GGUF header says. Core parses it, the hub caches it by the file's sha256, the estimate reads it.

/** A header value that is one number for the whole model or one per layer. */
const PerModelOrLayer = z.union([z.number().nonnegative(), z.array(z.number().nonnegative())]);

/**
 * The facts of a GGUF header the studio uses: the architecture, names, the block count and context length,
 * the attention shape for the KV estimate and, for a projector, whether it carries a vision encoder. A key the file
 * lacks is absent.
 */
export const GgufFactsSchema = z.object({
  architecture: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  sizeLabel: z.string().min(1).optional(),
  license: z.string().min(1).optional(),
  fileType: z.int().nonnegative().optional(),
  blockCount: Count.optional(),
  contextLength: Count.optional(),
  embeddingLength: Count.optional(),
  headCount: PerModelOrLayer.optional(),
  headCountKv: PerModelOrLayer.optional(),
  keyLength: Count.optional(),
  valueLength: Count.optional(),
  /** Only one layer in this many has a full attention KV cache (Qwen3.5: 4). */
  fullAttentionInterval: Count.optional(),
  slidingWindow: Count.optional(),
  /** `<architecture>.pooling_type`: set (above 0) on an embedding or ranking model, which a chat model never carries. */
  poolingType: Count.optional(),
  /** `clip.*` of a projector file. */
  projector: z
    .object({
      hasVisionEncoder: z.boolean().optional(),
      type: z.string().min(1).optional(),
    })
    .optional(),
});
/** The facts of a GGUF header. */
export type GgufFacts = z.infer<typeof GgufFactsSchema>;

/**
 * What reading a GGUF header gave: the facts, `{ complete: false }` when the bytes ended before the tokenizer keys (read
 * more), `{ newerVersion: true }` for a GGUF version above the ones the reader knows (not damaged: the engine needs an
 * update), or `{ broken: true }` for a bad magic (the «пошкоджено» fact; also how an installed file is checked).
 */
export const GgufHeaderSchema = z.union([
  z.object({ complete: z.literal(true), facts: GgufFactsSchema }),
  z.object({ complete: z.literal(false) }),
  z.object({ newerVersion: z.literal(true) }),
  z.object({ broken: z.literal(true) }),
]);
/** What reading a GGUF header gave. */
export type GgufHeader = z.infer<typeof GgufHeaderSchema>;

/**
 * Why a model that loads is no assistant: `embedding` (it turns text into numbers, or ranks it) or `speech` (it makes
 * sound). Such a model stays listed with a word and is never offered as the assistant.
 */
export const NotAssistantSchema = z.enum(['embedding', 'speech']);
/** Why a model that loads is no assistant. */
export type NotAssistant = z.infer<typeof NotAssistantSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Parameters

/** A model family's recommended parameters: the architectures it covers decide which one a model gets. */
export const LLM_PROFILE_IDS = ['qwen35', 'gemma4', 'ministral3', 'general'] as const;
/** The id of a family profile. */
export const LlmProfileIdSchema = z.enum(LLM_PROFILE_IDS);
/** The id of a family profile. */
export type LlmProfileId = z.infer<typeof LlmProfileIdSchema>;

/**
 * The context a model starts with and how it samples: the values of level 1 (`recommended`), the result of level 2 (`effective`).
 * Every field has a value, so a slider always has its notch (a «—» profile cell is llama.cpp's own default,
 * `LLM_SAMPLING_DEFAULTS`).
 */
export const LlmParamsSchema = z.object({
  context: LlmContextSchema,
  temperature: z.number(),
  topP: z.number(),
  topK: z.int(),
  minP: z.number(),
  presencePenalty: z.number(),
});
/** The context a model starts with and how it samples. */
export type LlmParams = z.infer<typeof LlmParamsSchema>;

/**
 * One model on this PC, a quant of a repo or a hand-placed file. `id` is the path under the `llm` folder and is what
 * `llm.local.active` stores. `recommended` is level 1 (the family profile), `overrides` the user's departures (level 2),
 * `effective` the two merged — the notch and the default of the sliders. `needMb` and `fit` are judged for `effective`
 * (its context). `readOnly`: the file sits in a read-only root.
 */
export const LlmInstalledSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  quant: z.string(),
  bytes: BytesSchema,
  projector: z.object({ name: z.string().min(1), bytes: BytesSchema }).optional(),
  vision: z.boolean(),
  /** The header is not a GGUF: shown as «пошкоджено», never offered as active. */
  broken: z.literal(true).optional(),
  /** The file's GGUF version is newer than the reader knows: «Потрібне оновлення рушія», never offered as active. */
  needsNewerEngine: z.literal(true).optional(),
  /** The model loads but cannot chat (embeddings, speech): listed with a word, never offered as active. */
  notAssistant: NotAssistantSchema.optional(),
  architecture: z.string().min(1).optional(),
  contextMax: Count.optional(),
  /** The model's layer count from its header (`block_count`): the top of the «Частково» slider; absent when the header gives none. */
  layers: Count.optional(),
  profile: LlmProfileIdSchema,
  recommended: LlmParamsSchema,
  overrides: LlmModelOverridesSchema,
  effective: LlmParamsSchema,
  needMb: Megabytes,
  fit: FitTierSchema,
  /**
   * The context sizes the card offers, ascending: 4k doubling up to the model's own length (`llmContextSteps`), those that do not
   * fit this PC left out (the smallest and the one in force always stay).
   */
  contexts: z.array(LlmContextSchema).min(1),
  /** Where it came from; absent for a hand-placed file («покладено вручну»). */
  origin: z.object({ repo: HfRepoIdSchema, revision: RevisionSchema, url: z.url() }).optional(),
  readOnly: z.boolean(),
});
/** One model on this PC. */
export type LlmInstalled = z.infer<typeof LlmInstalledSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// The catalog

/** One `.gguf` file of a repo, as a quant (`role` `model`) or a vision projector (`projector`). */
export const LlmHubFileSchema = z.object({
  /** The path inside the repo. */
  path: z.string().min(1),
  /** The quant label (`Q6_K`, `UD-Q4_K_XL`) or the stem when the name has none. */
  label: z.string().min(1),
  role: z.enum(['model', 'projector']),
  bytes: FileBytesSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * A quant split in parts (`-00001-of-00003`) is one model: `path` is its first part (what llama-server is given), `bytes` the sum of
   * the parts, `sha256` the first part's, and `parts` every part in order (each with its own size and hash).
   */
  parts: z
    .array(
      z.object({
        path: z.string().min(1),
        bytes: FileBytesSchema,
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(2)
    .optional(),
  /** A split quant with a part the repo does not offer whole (missing, or without a hash): listed, never downloaded. */
  split: z.literal(true).optional(),
  /** The quant the studio picks for the repo (the first of its preference list that fits the GPU). */
  recommended: z.literal(true).optional(),
  fit: FitTierSchema.optional(),
  needMb: Megabytes.optional(),
  state: HubFileStateSchema,
  /**
   * A projector on disk: the labels of the installed quants that pair it, so a delete names what loses its sight before it
   * runs; absent when none does.
   */
  usedBy: z.array(z.string().min(1)).min(1).optional(),
});
/** One `.gguf` file of a repo. */
export type LlmHubFile = z.infer<typeof LlmHubFileSchema>;

/** One repo of the catalog. The fields after `trusted` come from the background fill and are absent until it has read the repo. */
export const LlmHubRepoSchema = z.object({
  repo: HfRepoIdSchema,
  author: z.string().min(1),
  name: z.string().min(1),
  /** Where the list that names the repo comes from: Hugging Face. */
  provider: ProviderSchema,
  likes: Count,
  downloads: Count,
  createdAt: TimestampSchema.optional(),
  lastModified: TimestampSchema.optional(),
  license: z.string().min(1).optional(),
  /** What the licence allows, judged by the studio from its code; absent with the licence. */
  licenseClass: LicenseCommercialSchema.optional(),
  /** In the studio's shortlist: its place in the order. */
  curated: z.object({ order: Count }).optional(),
  /** The author is one the studio trusts (a quantiser or a maker it knows): a mark, never a gate. */
  trusted: z.boolean(),
  /** The model's architecture is newer than the studio's llama-server knows: it lists, and cannot load until the engine is updated. */
  needsNewerEngine: z.literal(true).optional(),
  /** The model loads but cannot chat (embeddings, speech): listed with a word. */
  notAssistant: NotAssistantSchema.optional(),
  architecture: z.string().min(1).optional(),
  /** The size label, e.g. `4B`. */
  params: z.string().min(1).optional(),
  contextMax: Count.optional(),
  /** The repo has a projector. */
  vision: z.boolean().optional(),
  quantCount: Count.optional(),
  recommended: LlmHubFileSchema.optional(),
  /** The smallest runnable quant, only when none is recommended: its size and fit stay on the row beside «choose a quant». */
  smallest: LlmHubFileSchema.optional(),
  /** How the recommended quant, else the smallest, fits this PC; `unknown` until it is known. */
  fit: FitTierSchema,
  /**
   * How far the repo's download is, whatever quant the user started (the studio's `run` over every file of it queued since it was last
   * idle). Absent when none is in flight.
   */
  download: DownloadRunSchema.optional(),
  /** The repo's files need a token of this source and none is stored (a gated Hugging Face repo): the key row shows. Absent otherwise. */
  needsKey: SourceKeyNameSchema.optional(),
  /** The download stands locked until the user stores the token (a gated Hugging Face repo with none stored). Absent otherwise. */
  keyLocked: z.literal(true).optional(),
  /** Some file of the repo is on this PC. */
  installed: z.boolean(),
  /**
   * The installed ids of the repo's quants on this PC, whatever their origin: a file placed by hand whose sha256 is a quant's counts here (it has no `origin.repo`), so the card of the repo is its card.
   * Absent while the detail is unread (the origin then tells which models came from the repo).
   */
  here: z.array(z.string().min(1)).optional(),
  /**
   * Set on a row that is no repo but a file of the user's own that no repo claims (`provider` `local`, `author` `local`, `repo` `local/<id with every character outside `[\w.-]` as `_`>`):
   * the model as `llm.installed` lists it, so the card needs no second read. Such a row is always `installed`, comes after every repo, and takes the filters, the narrowing and the count like any row.
   */
  local: LlmInstalledSchema.optional(),
});
/** One repo of the catalog. */
export type LlmHubRepo = z.infer<typeof LlmHubRepoSchema>;

/**
 * The catalog's row for a model file of his own (an installed model no repo claims), under the `repo` key and `author` core gives it:
 * the one shape `llm.hubList` lists it in, for core and for the fakes that answer in its place.
 */
export const localHubRow = (model: LlmInstalled, repo: string, author: string): LlmHubRepo => ({
  repo,
  author,
  name: model.name,
  provider: 'local',
  likes: 0,
  downloads: 0,
  trusted: false,
  fit: model.fit,
  installed: true,
  vision: model.vision,
  ...(model.architecture === undefined ? {} : { architecture: model.architecture }),
  ...(model.contextMax === undefined ? {} : { contextMax: model.contextMax }),
  ...(model.needsNewerEngine === undefined ? {} : { needsNewerEngine: model.needsNewerEngine }),
  ...(model.notAssistant === undefined ? {} : { notAssistant: model.notAssistant }),
  local: model,
});

/**
 * The answer of `llm.hubList`: ONE page of the list, sorted, filtered by memory and narrowed on the backend. `items` are the
 * page's repos; `total` counts every row that matches (what the status line says), `next` is the cursor of the page after this one
 * (null at the end); `fetch` is the data's freshness and `gpu` the GPU's memory the fit words were judged against.
 */
export const LlmHubListSchema = z.object({
  fetch: HubFetchStateSchema,
  /** The GPU's total memory; null with no reading (every `fit` is then `unknown`). */
  gpu: z.object({ totalMb: Megabytes }).nullable(),
  /** The PC's RAM in MiB the fits were judged with (its half is the spill room); null with no reading. */
  ramMb: Megabytes.nullable(),
  items: z.array(LlmHubRepoSchema),
  ...HubPageResultShape,
});
/** The answer of `llm.hubList`. */
export type LlmHubList = z.infer<typeof LlmHubListSchema>;

/**
 * The answer of `llm.hubDetail`: the repo at its pinned `revision`, a plain-text README (≤ {@link HUB_README_MAX} characters,
 * `''` = none) with the same text as a `document`, every picture (4.9's `HubImage`, served by `GET /hub/images/<key>`), the quants and the projectors,
 * and the family profile its parameters start from.
 */
export const LlmHubDetailSchema = LlmHubRepoSchema.extend({
  revision: RevisionSchema,
  url: z.url(),
  licenseLink: z.url().optional(),
  readme: z.string().max(HUB_README_MAX),
  document: DocSchema,
  images: z.array(HubImageSchema),
  quants: z.array(LlmHubFileSchema),
  projectors: z.array(LlmHubFileSchema),
  profile: LlmProfileIdSchema,
  fetch: HubFetchStateSchema,
  /** The GPU's total memory the fits were judged against; null with no reading. */
  gpu: z.object({ totalMb: Megabytes }).nullable(),
  /** The PC's RAM in MiB the fits were judged with; null with no reading. */
  ramMb: Megabytes.nullable(),
});
/** The answer of `llm.hubDetail`. */
export type LlmHubDetail = z.infer<typeof LlmHubDetailSchema>;

/** How `llm.hubList` orders the list: the studio's shortlist first, or the most downloaded, liked or newly created first. */
export const LLM_HUB_SORTS = ['recommended', 'popular', 'liked', 'new'] as const;
/** How `llm.hubList` orders the list. */
export const LlmHubSortSchema = z.enum(LLM_HUB_SORTS);
/** How `llm.hubList` orders the list. */
export type LlmHubSort = z.infer<typeof LlmHubSortSchema>;

/**
 * The filter fields of the «LLM» catalog, in the order the popover lists them. `memory` is
 * single (the recommended quant's fit), the rest are multi: `maker` (who made the model), `family`
 * (the GGUF architecture), `author` (the id prefix), `quant`, `size` ({@link SIZE_CLASSES} of the total parameters), `license`;
 * `context` (the smallest context length) and `vision` (has a projector) are single with `any` as the default; `provider` (`PROVIDERS`) is multi.
 */
export const LLM_FIELDS = [
  {
    id: 'memory',
    kind: 'single',
    options: MEMORY_FILTER_IDS,
    default: MEMORY_FILTER_DEFAULT,
  },
  { id: 'maker', kind: 'multi' },
  { id: 'family', kind: 'multi' },
  { id: 'author', kind: 'multi' },
  { id: 'quant', kind: 'multi' },
  { id: 'size', kind: 'multi' },
  { id: 'context', kind: 'single', options: ['any', '8k', '32k', '128k'], default: 'any' },
  { id: 'vision', kind: 'single', options: ['any', 'yes'], default: 'any' },
  { id: 'license', kind: 'multi' },
  PROVIDER_FIELD,
] as const satisfies readonly FilterFieldDef[];

/** The `filters` of the «LLM» catalog: a strict record over {@link LLM_FIELDS}. */
export const LlmFiltersSchema = filtersSchema(LLM_FIELDS);

/**
 * Input of `llm.hubList`: a wide search over all of Hugging Face (`search`, 3–60 characters) or, absent, the
 * studio's catalog; either way the list is ordered by `sort`, cut by `filters` over {@link LLM_FIELDS} (default `{}`: every single
 * field reads its default, so «Підтримуються» — the `memory` field's `vram-ram` — is on), kept to the repos with a
 * file on this PC by `installed`, narrowed by `narrow` (a text the repo id holds, case and accents folded) and answered in pages:
 * `limit` rows (default 50, at most 100) from `cursor` (absent = the first page; the `next` of the page before).
 */
export const LlmHubListInputSchema = z.strictObject({
  search: z.string().trim().min(3).max(60).optional(),
  sort: LlmHubSortSchema.default('recommended'),
  filters: LlmFiltersSchema.default({}),
  /** Only the repos with a file on this PC («Лише встановлені»); default off. */
  installed: z.boolean().default(false),
  ...HubPageInputShape,
});
/** Input of `llm.hubList` (the side a client writes). */
export type LlmHubListInput = z.input<typeof LlmHubListInputSchema>;
/** Input of `llm.hubList` as the use case reads it, with the defaults filled in. */
export type LlmHubListQuery = z.output<typeof LlmHubListInputSchema>;

/**
 * Input of `llm.hubFacets`: the list input without paging or sort (`search`, `filters`, `installed`, `narrow`) plus the scope
 * of `FacetsScopeShape` (`field`, `all: true`). The answer is a `Facet[]` in the order of {@link LLM_FIELDS}; without a GPU reading it
 * leaves the `memory` facet out.
 */
export const LlmHubFacetsInputSchema = z
  .strictObject({
    search: z.string().trim().min(3).max(60).optional(),
    filters: LlmFiltersSchema.default({}),
    /** As in `llm.hubList`: the counts follow the installed-only choice. */
    installed: z.boolean().default(false),
    narrow: HubPageInputShape.narrow,
    ...FacetsScopeShape,
  })
  .refine(allNeedsField, ALL_NEEDS_FIELD);
/** Input of `llm.hubFacets` (the side a client writes). */
export type LlmHubFacetsInput = z.input<typeof LlmHubFacetsInputSchema>;
/** Input of `llm.hubFacets` as the use case reads it. */
export type LlmHubFacetsQuery = z.output<typeof LlmHubFacetsInputSchema>;

/** Input of `llm.hubDetail`. */
export const LlmHubDetailInputSchema = z.strictObject({ repo: HfRepoIdSchema });
/** Input of `llm.hubDetail`. */
export type LlmHubDetailInput = z.infer<typeof LlmHubDetailInputSchema>;

/** Input of `llm.download`: one quant of a repo (its projector is queued right after the first quant). */
export const LlmDownloadInputSchema = z.strictObject({
  repo: HfRepoIdSchema,
  path: z.string().min(1),
});
/** Input of `llm.download`. */
export type LlmDownloadInput = z.infer<typeof LlmDownloadInputSchema>;

/** Output of `llm.download`: the files queued, the model first and then its projector, as they stand. */
export const LlmDownloadResultSchema = z.object({ files: z.array(LlmHubFileSchema) });
/** Output of `llm.download`. */
export type LlmDownloadResult = z.infer<typeof LlmDownloadResultSchema>;

/** Input of `llm.cancelDownload`. */
export const LlmDownloadCancelInputSchema = z.strictObject({
  repo: HfRepoIdSchema,
  path: z.string().min(1),
});
/** Input of `llm.cancelDownload`. */
export type LlmDownloadCancelInput = z.infer<typeof LlmDownloadCancelInputSchema>;

/** Output of `llm.cancelDownload`: false when nothing of that file was queued or running (idempotent). */
export const LlmDownloadCancelResultSchema = z.object({ cancelled: z.boolean() });
/** Output of `llm.cancelDownload`. */
export type LlmDownloadCancelResult = z.infer<typeof LlmDownloadCancelResultSchema>;

/** Input of `llm.openFolder`: the folder of the model `id`, or the models' folder without one. */
export const LlmOpenFolderInputSchema = z.strictObject({ id: z.string().min(1).optional() });
/** Input of `llm.openFolder`. */
export type LlmOpenFolderInput = z.infer<typeof LlmOpenFolderInputSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Installed models (the schema stands above, in front of the catalog's rows: a row of the user's own file carries it)

/** Whether the model can be the assistant: its file reads, the engine can load it, and it chats. */
export const canBeAssistant = (
  model: Pick<LlmInstalled, 'broken' | 'needsNewerEngine' | 'notAssistant'>,
): boolean =>
  model.broken !== true && model.needsNewerEngine !== true && model.notAssistant === undefined;

/** The answer of `llm.installed`: the models and the folder new downloads go to (absent with no writable model root). */
export const LlmInstalledListSchema = z.object({
  models: z.array(LlmInstalledSchema),
  folder: z.string().min(1).optional(),
});
/** The answer of `llm.installed`. */
export type LlmInstalledList = z.infer<typeof LlmInstalledListSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// The server

/**
 * Why a start failed, read from the run's own log: `out-of-memory`, `unknown-architecture` (llama.cpp does not
 * know the model), `broken-file`, `vision` (the projector would not load), `ports-busy`, `timeout`, `crashed` (three
 * crashes in ten minutes), else `other`. The SPA words each one.
 */
export const LLM_START_FAILURES = [
  'out-of-memory',
  'unknown-architecture',
  'broken-file',
  'vision',
  'ports-busy',
  'timeout',
  'crashed',
  'other',
] as const;
/** Why a start of llama-server failed. */
export const LlmStartFailureSchema = z.enum(LLM_START_FAILURES);
/** Why a start of llama-server failed. */
export type LlmStartFailure = z.infer<typeof LlmStartFailureSchema>;

/**
 * Where the helper's server stands. `stopped` (it sleeps; the next call starts it), `waiting` (a start is queued
 * for the GPU lane), `starting`, `ready`, `failed` (sticky until a change or a retry; `reason`), `no-model` (source
 * studio, nothing picked or the file is gone), `no-engine` (`llama-server.exe` is missing). With source `external`
 * the state is `stopped` and nothing else is said.
 */
export const LLM_SERVER_STATES = [
  'stopped',
  'waiting',
  'starting',
  'ready',
  'failed',
  'no-model',
  'no-engine',
  'stopping',
] as const;

/**
 * The answer of `llm.restart` and `llm.server`, and the data of an `llm.server` event. `stopping` is the server
 * being stopped by an unload. `stale`: the settings changed since the server loaded, so «Перезавантажити»
 * is due; the server keeps running until then.
 */
export const LlmServerStatusSchema = z.object({
  source: LlmSourceSchema,
  state: z.enum(LLM_SERVER_STATES),
  stale: z.boolean().optional(),
  /** The installed id the server runs or is starting. */
  model: z.string().min(1).optional(),
  device: DeviceSchema.optional(),
  port: z.int().min(1).max(65535).optional(),
  reason: LlmStartFailureSchema.optional(),
  /** When the state began. */
  since: TimestampSchema,
});
/** Where the helper's server stands. */
export type LlmServerStatus = z.infer<typeof LlmServerStatusSchema>;

/**
 * The `details.reason` an `LLM_UNAVAILABLE` error gains with source `studio`; today's `details.kind` (`unreachable`, `timeout`)
 * stays beside it. `not-loaded`: the studio's server is not running and no load is queued for the call.
 */
export const LLM_UNAVAILABLE_REASONS = ['no-model', 'failed', 'no-engine', 'not-loaded'] as const;

/** The details of an `LLM_UNAVAILABLE` error; other keys are allowed and kept. */
export const LlmUnavailableDetailsSchema = z.looseObject({
  kind: z.string().optional(),
  reason: z.enum(LLM_UNAVAILABLE_REASONS).optional(),
});
/** The details of an `LLM_UNAVAILABLE` error. */
export type LlmUnavailableDetails = z.infer<typeof LlmUnavailableDetailsSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Events

/**
 * Data of an `llm.download` event: the fields of a `loras.download` event plus the file's `role`. `name` is the catalog
 * name the file will have; `error` is there when the state is `failed`.
 */
export const LlmDownloadEventSchema = LoraDownloadEventSchema.extend({
  role: z.enum(['model', 'projector']),
});
/** Data of an `llm.download` event. */
export type LlmDownloadEvent = z.infer<typeof LlmDownloadEventSchema>;

/** Data of an `llm.hub` event: the cached list (`list`) or the models on disk (`installed`) changed (at most one per 2 s). */
export const LlmHubChangedSchema = z.object({ what: z.enum(['list', 'installed']) });
/** Data of an `llm.hub` event. */
export type LlmHubChanged = z.infer<typeof LlmHubChangedSchema>;
