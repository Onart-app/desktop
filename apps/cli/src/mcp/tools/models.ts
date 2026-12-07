import {
  DIFFUSION_SORTS,
  HELPER_KINDS,
  HUB_PAGE,
  PROVIDERS,
  MEMORY_FILTER_IDS,
  ModelInfoSchema,
  ModelIdSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { notFound } from '../../failure.ts';
import { helpersCommand } from '../../helpers-commands.ts';
import { loraRecommendedCommand, lorasCommand } from '../../manage-commands.ts';
import {
  catalogCommand,
  downloadsCommand,
  familyCommand,
  loraHubCommand,
} from '../../models-command.ts';
import { ask, succeed } from '../../studio-call.ts';
import { checkFields } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome, StudioContext } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';
import type { ModelInfo } from '@onart/contracts';

const ACTIONS = [
  'list',
  'loras',
  'lora_recommended',
  'lora_hub',
  'catalog',
  'helpers',
  'downloads',
  'family',
] as const;

/** The fields each action takes (a field outside its row is refused). */
export const MODELS_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: { optional: ['model', 'missing'] },
  loras: { optional: ['model'] },
  lora_recommended: { required: ['name'], optional: ['model'] },
  lora_hub: { optional: ['model', 'search', 'provider', 'limit', 'cursor'] },
  catalog: { optional: ['sort', 'memory', 'provider', 'narrow', 'limit', 'cursor'] },
  helpers: { optional: ['model', 'kind', 'provider', 'narrow', 'limit', 'cursor'] },
  downloads: {},
  family: { required: ['model', 'family'] },
};

const ModelsInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'list (default): the models with modes (each with the inputs it takes: refs, init, mask, and images: its named inputs with name, min and max, filled by generate.images; inputs.size "init" means the frame is the init image’s own size, "firstRef" the first reference’s proportion), profiles, aspects and limits. loras: the LoRA catalog with trigger words. lora_recommended: what an installed LoRA’s own file and card recommend (strength, steps, cfg, sampler, scheduler, size, each with its source and line; absent when it states none) and its trigger words, for a model (default: the studio’s default). lora_hub: the Hugging Face and Civitai LoRAs for a model (read-only; downloads are the user’s; provider civitai keeps Civitai’s rows, each repo civitai/<id>; a Civitai file is tried with no key, and a row with keyLocked is one Civitai refused: it waits for a key only the user stores): those of its base models, or a search for its family when it names none; with search, a wide search whatever base a LoRA names. catalog: the diffusion model catalog, the models the studio can download and run, each with its fit on this PC and how much is installed (read-only; downloads are the user’s); a row with "unbuilt" is a template of the ComfyUI index the studio cannot build into a model yet, and the text says why (it has no files and cannot be installed). helpers: the helper models (upscalers, restorers, cut-out models, preview decoders) with the id a request names, the licence, the file’s state here, the installed models a preview decoder fits and, when a row cannot be used, its reason (read-only; downloads and the pick of each kind are the user’s). downloads: the files the studio is downloading now (models, LoRAs, GGUF), each queued or downloading with received and total bytes, the failures it keeps (failed) and the .part files of stopped downloads (leftovers, with their name and bytes; api_change models.deleteLeftover deletes one). family: sets the family a model file the user dropped in his folders runs on (model: its local-… id from catalog, family: an entry id from its local.candidates, generic, or none to clear); the folder, the file and its deletion stay the user’s.',
    ),
  model: ModelIdSchema.optional().describe(
    'With list: that model alone. With loras: only the LoRAs that model can take are returned, each with its compatibility, where unknown means it could not be checked for that model but can be used (without it, the whole catalog). With lora_hub: the model they are for (default: the studio’s default model). With helpers: only the preview decoders that fit that installed model (each decoder row also says, in fits, the installed models it fits).',
  ),
  name: z
    .string()
    .min(1)
    .optional()
    .describe(
      "With lora_recommended: the LoRA's catalog name (action loras lists them); it must be installed.",
    ),
  search: z
    .string()
    .trim()
    .min(3)
    .max(60)
    .optional()
    .describe(
      'With lora_hub: a wide search over all LoRAs of Hugging Face and Civitai (3-60 characters).',
    ),
  missing: z
    .boolean()
    .optional()
    .describe(
      'With list: also the catalog models whose files are not all here, each with files (installed: complete, downloading, partial or none; bytes; missingBytes).',
    ),
  sort: z
    .enum(DIFFUSION_SORTS)
    .optional()
    .describe('With catalog: popular (default), new or recommended (what fits this PC first).'),
  memory: z
    .enum(MEMORY_FILTER_IDS)
    .optional()
    .describe(
      'With catalog: which fit to show. vram = fits the GPU, vram-ram (default) = also what fits with the RAM, all = everything.',
    ),
  narrow: z
    .string()
    .trim()
    .max(60)
    .optional()
    .describe(
      'With catalog or helpers: only rows whose name, maker, size or file holds this text.',
    ),
  family: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'With family: the entry id the model file runs on (from the local row’s candidates), generic (the generic checkpoint graph, a whole checkpoint only) or none (clears the choice).',
    ),
  kind: z.enum(HELPER_KINDS).optional().describe('With helpers: one kind only.'),
  provider: z
    .enum(PROVIDERS)
    .optional()
    .describe(
      "With lora_hub, catalog or helpers: only rows from this provider (a row's provider is the host its files come from: huggingface, openmodeldb, github, civitai, or local for the user's own file).",
    ),
  limit: z
    .int()
    .min(1)
    .max(HUB_PAGE.max)
    .optional()
    .describe('With catalog, lora_hub or helpers: rows per page (default 50; helpers 20).'),
  cursor: z
    .int()
    .nonnegative()
    .optional()
    .describe('With catalog, lora_hub or helpers: the next of the previous page.'),
});

/** A model as an agent needs it: everything a request can name, without the engine; `remote` says a model spends money on a provider's server. */
function conciseModel(model: ModelInfo): Record<string, unknown> {
  return {
    id: model.id,
    name: model.name,
    modes: model.modes,
    profiles: model.profiles,
    aspects: model.aspects,
    supports: model.supports,
    steps: model.steps,
    cfg: model.cfg,
    samplers: model.samplers,
    schedulers: model.schedulers,
    ...(model.knobs && { knobs: model.knobs }),
    ...(model.suited && { suited: model.suited }),
    ...(model.limits && { limits: model.limits }),
    ...(model.files && { files: model.files }),
    ...(model.remote && { remote: model.remote }),
  };
}

/** `models.list`, concise: `{ models }`; `model` narrows it to one (`NOT_FOUND` otherwise). */
async function modelsList(
  ctx: StudioContext,
  only: string | undefined,
  missing: boolean | undefined,
): Promise<CliOutcome> {
  const all = await ask(ctx, 'models.list', ModelInfoSchema.array(), (client, options) =>
    client.models.list(missing === true ? { missing } : undefined, options),
  );
  const models = only === undefined ? all : all.filter((model) => model.id === only);
  if (only !== undefined && models.length === 0) {
    return notFound(`No model "${only}"; known: ${all.map((model) => model.id).join(', ')}`, {
      model: only,
    });
  }
  return succeed({ models: models.map(conciseModel) }, `${String(models.length)} model(s)`);
}

/** The catalog entry an agent needs: name, label, fit and trigger words (no hashes, no paths). */
function conciseLoras(outcome: CliOutcome): CliOutcome {
  if ('error' in outcome) {
    return outcome;
  }
  const { loras } = outcome.result as { loras: Record<string, unknown>[] };
  return {
    ...outcome,
    result: {
      loras: loras.map((lora) => ({
        name: lora.name,
        label: lora.label,
        compatibility: lora.compatibility,
        ...(lora.reason !== undefined && { reason: lora.reason }),
        triggerWords: lora.triggerWords,
      })),
    },
  };
}

/**
 * The catalog as an agent needs it: each model with its fit and install state, no picture path or rank. `fit` says how the
 * chosen files sit on this PC: full = the GPU holds them, partial = GPU and RAM together (slow), none = neither, unknown = no GPU reading.
 */
/** The fields of a catalog row an agent has no use for: the picture path, the sort rank and where the graph came from. */
const CATALOG_HIDDEN: ReadonlySet<string> = new Set(['thumb', 'rank', 'source']);

function conciseCatalog(outcome: CliOutcome): CliOutcome {
  if ('error' in outcome) {
    return outcome;
  }
  const page = outcome.result as { items: Record<string, unknown>[] } & Record<string, unknown>;
  return {
    ...outcome,
    result: {
      ...page,
      items: page.items.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => !CATALOG_HIDDEN.has(key))),
      ),
    },
  };
}

type ModelsArgs = z.infer<typeof ModelsInput>;

/** What each action does, over the functions `onart` calls. */
const RUN: Readonly<
  Record<(typeof ACTIONS)[number], (input: ModelsArgs, tool: ToolContext) => Promise<CliOutcome>>
> = {
  list: (input, tool) => onStudio(tool, (ctx) => modelsList(ctx, input.model, input.missing)),
  loras: async (input, tool) =>
    conciseLoras(await onStudio(tool, (ctx) => lorasCommand(ctx, { model: input.model }))),
  lora_recommended: (input, tool) =>
    onStudio(tool, (ctx) => loraRecommendedCommand(ctx, input.name ?? '', { model: input.model })),
  lora_hub: async (input, tool) =>
    conciseCatalog(await onStudio(tool, (ctx) => loraHubCommand(ctx, input))),
  catalog: async (input, tool) =>
    conciseCatalog(await onStudio(tool, (ctx) => catalogCommand(ctx, input))),
  helpers: (input, tool) =>
    onStudio(tool, (ctx) => helpersCommand(ctx, { ...input, for: input.model })),
  downloads: (_input, tool) => onStudio(tool, (ctx) => downloadsCommand(ctx)),
  family: (input, tool) =>
    onStudio(tool, (ctx) => familyCommand(ctx, input.model, input.family ?? '')),
};

/** `models`: `models.list`, `onart loras`, `onart loras hub`, `onart models --catalog`, `onart helpers`, `onart models --downloads`. */
export async function runModels(input: ModelsArgs, tool: ToolContext): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  return checkFields('models', action, input, MODELS_FIELDS) ?? RUN[action](input, tool);
}

/** The `models` tool. */
export const modelsTool = defineTool({
  name: 'models',
  title: 'Onart models',
  description:
    'What a request can name: each model with its modes, profiles, aspects, samplers, own knobs (name, kind, default, range or options: set them in generate.params) and limits, and (action loras) the LoRA catalog with trigger words. Ask before you pick a model, mode or LoRA; pass model to loras to get the verdict of each for it (compatible, unknown or incompatible with the reason; all can be used, a doubtful one with a warning). Action lora_hub lists the LoRAs of Hugging Face for a model. Action catalog lists the diffusion model catalog: what the studio could download and run on this PC, with the fit of each model and whether it is installed; only an installed model can be named in a request.',
  input: ModelsInput,
  annotations: {
    title: 'Onart models',
    readOnlyHint: false, // the family action sets models.families; every other action only reads
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  run: runModels,
});
