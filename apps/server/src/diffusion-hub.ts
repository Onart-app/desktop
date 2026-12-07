import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import {
  makeDiffusionCatalog,
  makeDiffusionDetail,
  makeDiffusionFacets,
  makeDiffusionHub,
  makeDiffusionRows,
  memoryBudget,
} from '@onart/core';
import { makeDiffusionCacheFiles, systemClock, systemTimers } from '@onart/infra';

import { entryThumbPath } from './entry-thumbs.ts';

import type { EntryThumb, RemoteThumbs } from './entry-thumbs.ts';
import type {
  DiffusionCatalogUseCase,
  DiffusionDetailDeps,
  DiffusionDetailUseCase,
  DiffusionRowsDeps,
  DiffusionFacets,
  FamilyContext,
  MemoryProbe,
  RoleVariants,
  RowsSource,
  ThumbIndex,
  UnbuiltTemplate,
} from '@onart/core';
import type {
  DiffusionLocal,
  Manifest,
  ModelDownloadResult,
  ModelId,
  ModelInstallInput,
  ModelInstallResult,
  ModelParams,
  SourceKeyName,
} from '@onart/contracts';
import type { FilePresence } from '@onart/core';
import type { WiredLocalModels } from './local-models.ts';
import type { makeHfClient } from '@onart/infra';

/** The `models.catalog | catalogFacets | detail` use cases and the shutdown hook. */
export interface DiffusionHubRoutes {
  /** One page of the catalog (the registered models that carry a `catalog` block), sorted, filtered, narrowed and marked by memory fit. Local data only. */
  catalog: DiffusionCatalogUseCase;
  /** The counts the filter popover shows, per field. */
  catalogFacets: DiffusionFacets;
  /** One model's card: the row, the description, the README and pictures of its Hugging Face card (cached by commit), the three levels of parameters. */
  detail: DiffusionDetailUseCase;
  /**
   * `models.install`: judges the press afresh (`stale` when the repo moved on), writes the record of the repo's file, registers the model
   * it makes and queues its file with the family's missing parts. Loads nothing.
   */
  install: (input: ModelInstallInput) => Promise<ModelInstallResult>;
  /** Studio shutdown: aborts the card requests in flight. */
  stop: () => Promise<void>;
}

/** What `buildDiffusionHub` is built from. */
export interface DiffusionHubContext {
  dataDir: string;
  /** The registered models as the adapters wrote them (the recommended values; never the `models.params` overlay). */
  manifests: () => readonly Manifest[];
  /** Which files of a model are on this PC or queued (`ModelFilesRoutes.presence`: name and size, never a hash). */
  presence: (manifest: Manifest) => Promise<FilePresence[]>;
  /** The files a model loads (the studio's ONE `chosenVariants`). */
  chosenVariants: (model: ModelId) => Readonly<Record<string, string>>;
  /** The GPU memory the models are judged against, in MiB, after a fresh nvidia-smi reading (the studio's budget; null when it has none). */
  budgetMb: () => Promise<number | null>;
  /** The ONE memory probe of the studio. */
  memory: MemoryProbe;
  /** The user's `models.params`, read at each call. */
  params: () => Readonly<Partial<Record<ModelId, ModelParams>>>;
  /** The studio's one Hugging Face client (shared with the LoRA and LLM hubs: one rate view). */
  client: ReturnType<typeof makeHfClient>;
  /** The picture index shared by every hub. */
  thumbs: ThumbIndex;
  /** The shipped thumbnail of an entry (`templateThumb`; the world brings its own for its synthetic entries). */
  entryThumb: EntryThumb;
  /** The pictures of the entries built from the templates index, which ship none. */
  remoteThumbs?: RemoteThumbs | undefined;
  /**
   * The templates the index lists that did not build into models, and the model files of the user's own that cannot run, with their
   * reasons (rows of the catalog without files).
   */
  unbuilt?: (() => readonly UnbuiltTemplate[]) | undefined;
  /** What the row of a runnable model file of the user's own says of its file; `undefined` for any other model. */
  localOf?: ((id: ModelId) => DiffusionLocal | undefined) | undefined;
  /** Whether a finished frame was made with a model installed from Hugging Face; `undefined` for any other model. */
  verifiedOf?: ((id: ModelId) => boolean | undefined) | undefined;
  /** The records of the checkpoints installed from Hugging Face: what `install` reads and writes. */
  installs?: Pick<WiredLocalModels, 'installed' | 'install'> | undefined;
  /** Queues the missing files of the named models on the studio's one download chain (`models.download { targets }`). */
  download: (targets: readonly string[]) => Promise<ModelDownloadResult>;
  /** The version of the templates index the catalog was last built from. */
  templatesVersion?: (() => string) | undefined;
  /** Called whenever the rows are read, so the catalog of templates can refresh itself when its store is old; must not wait. */
  onRead?: (() => void) | undefined;
  /** The families a file of a Hugging Face repo is judged against: the catalog's entries, the generic graph and the families the engine waits for. */
  family: () => FamilyContext;
  /** Whether a source's token is stored: a gated repo is listed with its download locked until it is. */
  keySet: (source: SourceKeyName) => boolean;
  /** Told when what a Hugging Face row says changed (its list arrived, the background reader read a repo): the studio publishes `models.catalog-changed`. */
  onHubChanged: () => void;
  /** The pause after a failed card request; a minute. */
  retryMs?: number | undefined;
}

/**
 * The «Дифузія» catalog: core's rows, catalog, facets and detail over the registered manifests, the files' presence,
 * the studio's GPU budget and RAM probe, the JSON cache under `data/cache/hub/diffusion` (a card is cached by its commit; the lists of
 * repos, their details and the headers of their files too) and the studio's one Hugging Face client. The index's models are local data; Hugging
 * Face is touched when a card opens and for the repos of its own door (the most downloaded text-to-image repos and the families' finetunes,
 * listed beside the index, read in the background for the rows the user sees). The rows are built by ONE builder the three use cases
 * share, so they judge against the same GPU budget.
 */
export const buildDiffusionHub = (context: DiffusionHubContext): DiffusionHubRoutes => {
  const stopping = new AbortController();
  const cache = makeDiffusionCacheFiles(join(context.dataDir, 'cache', 'hub', 'diffusion'));
  void cache.trim();
  const hub = makeDiffusionHub({
    client: context.client,
    cache,
    clock: systemClock,
    timers: systemTimers,
    family: context.family,
    keySet: context.keySet,
    changed: context.onHubChanged,
    installed: context.installs?.installed,
    signal: stopping.signal,
    ...(context.retryMs === undefined ? {} : { retryMs: context.retryMs }),
  });
  const rowsDeps: DiffusionRowsDeps = {
    hub,
    manifests: context.manifests,
    presence: (manifest: Manifest) => context.presence(manifest),
    chosen: (manifest: Manifest): RoleVariants => context.chosenVariants(manifest.id),
    budgetMb: context.budgetMb,
    memory: context.memory,
    thumb: entryThumbPath(context.entryThumb, context.thumbs, context.remoteThumbs),
    ...(context.unbuilt === undefined ? {} : { unbuilt: context.unbuilt }),
    ...(context.localOf === undefined ? {} : { localOf: context.localOf }),
    ...(context.verifiedOf === undefined ? {} : { verifiedOf: context.verifiedOf }),
    ...(context.templatesVersion === undefined
      ? {}
      : { templatesVersion: context.templatesVersion }),
  };
  const read = makeDiffusionRows(rowsDeps);
  const rows: RowsSource = (search) => {
    context.onRead?.();
    return read(search);
  };
  const detailDeps: DiffusionDetailDeps = {
    ...rowsDeps,
    client: context.client,
    cache,
    thumbs: context.thumbs,
    clock: systemClock,
    params: context.params,
    signal: stopping.signal,
    ...(context.retryMs === undefined ? {} : { retryMs: context.retryMs }),
  };
  return {
    catalog: makeDiffusionCatalog(rowsDeps, rows),
    catalogFacets: makeDiffusionFacets(rowsDeps, rows),
    detail: makeDiffusionDetail(detailDeps, rows),
    install: async ({ repo, revision, file }) => {
      const { installs } = context;
      if (installs === undefined) {
        throw new AppError('INTERNAL', 'This studio keeps no installed checkpoints');
      }
      const { id, record } = await hub.plan({
        repo,
        revision,
        file,
        budget: await memoryBudget(rowsDeps),
      });
      // the record first, whole or not at all: a download that then fails leaves a model with no file, which the button offers again
      await installs.install(id, record);
      const { queued } = await context.download([id]);
      return { id, queued };
    },
    stop: async () => {
      stopping.abort();
      await hub.stop();
    },
  };
};
