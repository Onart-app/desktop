import {
  ActiveDownloadsSchema,
  DIFFUSION_SORTS,
  DiffusionCatalogInputSchema,
  DiffusionCatalogSchema,
  EndedDownloadsSchema,
  HardwareReportSchema,
  HubListInputSchema,
  DiffusionDetailSchema,
  HubListSchema,
  MEMORY_FILTER_IDS,
  ModelIdSchema,
  ModelInfoSchema,
  SettingsSetResultSchema,
} from '@onart/contracts';

import { CliAbort, invalidInput, invalidSchema, notFound } from './failure.ts';
import { providerFilter, providerRefusal } from './provider-flag.ts';
import { ask, askChange, askPoll, succeed } from './studio-call.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { DiffusionCatalog, EndedDownloads, ModelInfo } from '@onart/contracts';

/** What `onart models` was given. */
export interface ModelsFlags {
  /** The files on the studio's download chain now and what ended without its file (`models.downloads`, `models.endedDownloads`) instead of the models. */
  readonly downloads?: boolean | undefined;
  /** The «Дифузія» catalog (`models.catalog`) instead of the models a request can name (`models.list`). */
  readonly catalog?: boolean | undefined;
  /** With no `--catalog`: that model alone. */
  readonly model?: string | undefined;
  /** With no `--catalog`: also the catalog models whose files are not all here, each with its `files`. */
  readonly missing?: boolean | undefined;
  readonly sort?: string | undefined;
  /** The memory select: `vram`, `vram-ram` (the default) or `all`. */
  readonly memory?: string | undefined;
  /** `--provider`: the catalog's rows from this provider only. */
  readonly provider?: string | undefined;
  readonly narrow?: string | undefined;
  /** `--search`: with `--provider huggingface`, a wide search over all of Hugging Face's image models (what it finds, a repo that cannot run included); else the same as `--narrow`. */
  readonly search?: string | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: number | undefined;
  /**
   * With `--model`: the family of a model file of his own (`models.families`): an entry id from the catalog, `generic` for the generic
   * checkpoint graph, or `none` to clear the choice.
   */
  readonly family?: string | undefined;
  /** The plain list also says how each model fits this PC (`system.hardware`): the short answer shows it, `--full` does not. */
  readonly fits?: boolean | undefined;
}

/** The flags that only `--catalog` takes. */
const CATALOG_ONLY = ['sort', 'memory', 'provider', 'narrow', 'search', 'limit', 'cursor'] as const;

/** A model of the plain list with how it fits this PC, when the hardware read says. */
type FittedModel = ModelInfo & { readonly fit?: string };

/** `all` with each model's `fit` from the hardware read; a read that fails leaves them as they are. */
async function withFits(ctx: StudioContext, all: readonly ModelInfo[]): Promise<FittedModel[]> {
  try {
    const report = await ask(ctx, 'system.hardware', HardwareReportSchema, (client, options) =>
      client.system.hardware(undefined, options),
    );
    const fits = new Map(report.models.map((one) => [one.model, one.fit]));
    return all.map((model) => {
      const fit = fits.get(model.id);
      return fit === undefined ? model : { ...model, fit };
    });
  } catch (error) {
    if (error instanceof CliAbort) {
      return [...all];
    }
    throw error;
  }
}

/** The models of `all` named `id` (all of them without one): `{ models }`, or `NOT_FOUND` naming the known ones. */
const narrowed = (all: readonly FittedModel[], id: string | undefined): CliOutcome => {
  const models = all.filter((model) => id === undefined || model.id === id);
  return models.length === 0 && id !== undefined
    ? notFound(`No model "${id}"; known: ${all.map((model) => model.id).join(', ')}`, { model: id })
    : succeed(
        { models },
        `${String(models.length)} model(s); \`onart models --catalog\` lists what can be downloaded`,
      );
};

/**
 * `models.list`: what a request can name now, one model marked `default`; with `missing`, also the catalog models whose files are not all here.
 * The studio checks every model's files on disk to answer, so the bound is the patient one of `askPoll`: a list that took longer than the
 * default few seconds (the disk busy loading a model) is a late answer, and a run that gave up on it would pick its mode without the modes.
 */
export const studioModels = (ctx: StudioContext, missing?: boolean): Promise<ModelInfo[]> =>
  askPoll(ctx, 'models.list', ModelInfoSchema.array(), (client, options) =>
    client.models.list(missing === true ? { missing } : undefined, options),
  );

/** The model a request with no model takes (core marks it in `models.list`); undefined when the studio marks none. */
export const defaultModelOf = (models: readonly ModelInfo[]): ModelInfo | undefined =>
  models.find((model) => model.default === true);

/** `models.list`: `{ models }`; `--model` narrows it to one, `--missing` adds the catalog models whose files are not all here. */
async function listModels(
  ctx: StudioContext,
  only: string | undefined,
  options: Pick<ModelsFlags, 'missing' | 'fits'>,
): Promise<CliOutcome> {
  const wanted = ModelIdSchema.optional().safeParse(only);
  if (!wanted.success) {
    return invalidInput(`--model "${only ?? ''}" is not a model id`, { model: only });
  }
  const all = await studioModels(ctx, options.missing);
  return narrowed(options.fits === true ? await withFits(ctx, all) : all, wanted.data);
}

/** The object without its `undefined` values: a flag the caller did not give is not sent. */
const given = <T extends object>(values: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<T>;

/** The human line of a catalog page: how many rows of how many, the GPU, and how to read on. */
const catalogNote = (page: DiffusionCatalog): string => {
  const gpu = page.gpu === null ? 'no GPU reading' : `GPU ${String(page.gpu.totalMb)} MiB`;
  const more = page.next === null ? '' : `; more: --cursor ${String(page.next)}`;
  const unbuilt = page.items.filter(
    (item) => item.unbuilt !== undefined && item.hub === undefined,
  ).length;
  const notBuilt = unbuilt === 0 ? '' : `; ${String(unbuilt)} not built yet (see "unbuilt")`;
  const refused = page.items.filter((item) => item.hub !== undefined && item.unbuilt !== undefined);
  const cannot =
    refused.length === 0
      ? ''
      : `; ${String(refused.length)} Hugging Face repo(s) to choose a family for or that cannot run (see "unbuilt")`;
  return `${String(page.items.length)} of ${String(page.total)} model(s), ${gpu}${more}${notBuilt}${cannot}`;
};

/** Whether the flags ask Hugging Face's own list: `--provider huggingface` with `--search` is a wide search over all its image models. */
const isWideSearch = (flags: Pick<ModelsFlags, 'provider' | 'search'>): boolean =>
  flags.provider === 'huggingface' && flags.search !== undefined;

/** `models.catalog`: one page of `{ gpu, ramMb, templates, items, total, next }`, built from the flags. */
export async function catalogCommand(
  ctx: StudioContext,
  flags: Omit<ModelsFlags, 'catalog' | 'model' | 'missing'>,
): Promise<CliOutcome> {
  const refused = providerRefusal(flags.provider);
  if (refused !== undefined) {
    return refused;
  }
  const wide = isWideSearch(flags);
  const input = DiffusionCatalogInputSchema.safeParse(
    given({
      sort: flags.sort,
      filters: {
        ...(flags.memory === undefined ? {} : { memory: flags.memory }),
        ...providerFilter(flags.provider),
      },
      search: wide ? flags.search : undefined,
      narrow: wide ? flags.narrow : (flags.narrow ?? flags.search),
      limit: flags.limit,
      cursor: flags.cursor,
    }),
  );
  if (!input.success) {
    return invalidSchema(
      `catalog flags (--sort ${DIFFUSION_SORTS.join('|')}, --memory ${MEMORY_FILTER_IDS.join('|')}, --search takes 3-60 characters with --provider huggingface)`,
      input.error.issues,
    );
  }
  const page = await askPoll(ctx, 'models.catalog', DiffusionCatalogSchema, (client, options) =>
    client.models.catalog(input.data, options),
  );
  return succeed(page, catalogNote(page));
}

/** What `onart loras hub` was given. */
export interface LoraHubFlags {
  readonly model?: string | undefined;
  readonly search?: string | undefined;
  /** `--provider`: the LoRAs from this provider only. */
  readonly provider?: string | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: number | undefined;
}

/** The options of `onart loras hub` beside the model, which may fall to the studio's default. */
const LoraHubPageSchema = HubListInputSchema.omit({ model: true });

/**
 * `loras.hubList`: one page of `{ fetch, items, total, next, hidden }` of the Hugging Face and Civitai LoRAs for a model (the studio's default without
 * `--model`; `--provider civitai` keeps Civitai's rows, each a repo `civitai/<id>`): those of its base models, or with `--search` what a wide
 * search over all of Hugging Face finds, whatever base a LoRA names.
 */
export async function loraHubCommand(ctx: StudioContext, flags: LoraHubFlags): Promise<CliOutcome> {
  const refused = providerRefusal(flags.provider);
  if (refused !== undefined) {
    return refused;
  }
  const wanted = ModelIdSchema.optional().safeParse(flags.model);
  if (!wanted.success) {
    return invalidInput(`--model "${flags.model ?? ''}" is not a model id`, { model: flags.model });
  }
  const page = LoraHubPageSchema.safeParse(
    given({
      search: flags.search,
      filters: providerFilter(flags.provider),
      limit: flags.limit,
      cursor: flags.cursor,
    }),
  );
  if (!page.success) {
    return invalidSchema('loras hub flags (--search takes 3-60 characters)', page.error.issues);
  }
  const model = wanted.data ?? defaultModelOf(await studioModels(ctx))?.id;
  if (model === undefined) {
    return invalidInput('The studio has no default model: pass --model <id>');
  }
  const list = await askPoll(ctx, 'loras.hubList', HubListSchema, (client, options) =>
    client.loras.hubList({ ...page.data, model }, options),
  );
  const more = list.next === null ? '' : `; more: --cursor ${String(list.next)}`;
  return succeed(
    list,
    `${String(list.items.length)} of ${String(list.total)} LoRA repo(s) for ${model}${more}`,
  );
}

/** The human line of the downloads: how many files, how many of them run, and what ended without its file. */
const downloadsNote = (
  files: readonly { readonly state: string }[],
  ended: EndedDownloads,
): string => {
  const parts = [
    ...(files.length === 0
      ? []
      : [
          `${String(files.length)} file(s) on the download chain, ${String(files.filter((file) => file.state === 'downloading').length)} downloading`,
        ]),
    ...(ended.failed.length === 0 ? [] : [`${String(ended.failed.length)} failed`]),
    ...(ended.leftovers.length === 0
      ? []
      : [
          `${String(ended.leftovers.length)} leftover .part file(s) (resume: queue the file again; delete: onart api models.deleteLeftover)`,
        ]),
  ];
  return parts.length === 0 ? 'no downloads' : parts.join('; ');
};

/**
 * `models.downloads` and `models.endedDownloads`: `{ downloads, failed, leftovers }`. `downloads` are the queued or running files of
 * the three catalogs with their progress, `failed` the failures the studio keeps, `leftovers` the `.part` files of stopped
 * downloads that lie on disk (name and bytes, never a path).
 */
export async function downloadsCommand(ctx: StudioContext): Promise<CliOutcome> {
  const active = await ask(ctx, 'models.downloads', ActiveDownloadsSchema, (client, options) =>
    client.models.downloads(undefined, options),
  );
  const ended = await ask(ctx, 'models.endedDownloads', EndedDownloadsSchema, (client, options) =>
    client.models.endedDownloads(undefined, options),
  );
  return succeed({ ...active, ...ended }, downloadsNote(active.downloads, ended));
}

/** What `--family none` says: the choice is cleared and the file's family is read from the file again. */
const FAMILY_CLEARED = 'none';

/**
 * `models.families` through `settings.set`: the family a model file of the user's own runs on (an entry id, `generic`, or `none` to
 * clear the choice). Answers `{ model, family, row }`: the file's row after the choice (`unbuilt` says why it still cannot run, or that its
 * hash is being counted; `local` how its family was settled). Live; the choice is the PC's own, so a stale one reads as none.
 */
export async function familyCommand(
  ctx: StudioContext,
  model: string | undefined,
  family: string,
): Promise<CliOutcome> {
  const id = ModelIdSchema.safeParse(model);
  const wanted = ModelIdSchema.safeParse(family === FAMILY_CLEARED ? 'generic' : family);
  if (!id.success || !id.data.startsWith('local-')) {
    return invalidInput(
      '--family needs --model <id> of a model file of the user’s own (an id from onart models --catalog that starts with local-)',
      {
        model,
      },
    );
  }
  if (!wanted.success) {
    return invalidInput(`--family "${family}" is not an entry id, "generic" or "none"`, { family });
  }
  await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
    client.settings.set(
      { models: { families: { [id.data]: family === FAMILY_CLEARED ? null : family } } },
      options,
    ),
  );
  const row = await ask(ctx, 'models.detail', DiffusionDetailSchema, (client, options) =>
    client.models.detail({ id: id.data }, options),
  );
  const { local, unbuilt, installed } = row;
  return succeed(
    { model: id.data, family, row: { local, unbuilt, installed } },
    row.unbuilt === undefined ? `${id.data} runs` : `${id.data}: ${row.unbuilt}`,
  );
}

/**
 * `onart models [--catalog | --downloads]`: read-only. Bare, the models a request can name (`models.list`:
 * the ones that can run now); with `--catalog`, the «Дифузія» catalog (`models.catalog`) with each model's fit on this PC and
 * how much of it is installed; with `--downloads`, the files being downloaded now and what ended without its file. Starting a
 * download stays with the user's interface (10 to 25 GB each); a leftover `.part` is deleted with
 * `onart api models.deleteLeftover '<file>'`.
 */
export async function modelsCommand(ctx: StudioContext, flags: ModelsFlags): Promise<CliOutcome> {
  if (flags.family !== undefined) {
    const stray = (['catalog', 'downloads', 'missing', ...CATALOG_ONLY] as const).find(
      (name) => flags[name] !== undefined,
    );
    return stray === undefined
      ? familyCommand(ctx, flags.model, flags.family)
      : invalidInput(`--family takes only --model, not --${stray}`, { flag: stray });
  }
  if (flags.downloads === true) {
    const stray = (['catalog', 'model', 'missing', ...CATALOG_ONLY] as const).find(
      (name) => flags[name] !== undefined,
    );
    return stray === undefined
      ? downloadsCommand(ctx)
      : invalidInput(`--downloads takes no --${stray}`, { flag: stray });
  }
  if (flags.catalog !== true) {
    const stray = CATALOG_ONLY.find((name) => flags[name] !== undefined);
    return stray === undefined
      ? listModels(ctx, flags.model, flags)
      : invalidInput(`--${stray} needs --catalog`, { flag: stray });
  }
  const plain = (['model', 'missing'] as const).find((name) => flags[name] !== undefined);
  if (plain !== undefined) {
    return invalidInput(`--${plain} is for the plain list; --catalog takes --narrow`, {
      flag: plain,
    });
  }
  return catalogCommand(ctx, flags);
}
