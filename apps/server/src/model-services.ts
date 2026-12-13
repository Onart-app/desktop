import { templateThumb } from '@onart/comfy-template';
import { COMFY_TEMPLATES_VERSION } from '@onart/contracts';
import { holdsAnyFile, makeThumbIndex } from '@onart/core';
import {
  makeHuggingFaceTokenCheck,
  makeHelperPictures,
  makeHfClient,
  makeSqliteModelOrigins,
  modelRootAnswers,
} from '@onart/infra';

import { makeActDownloads } from './act-downloads.ts';
import { buildDiffusionHub } from './diffusion-hub.ts';
import { deletionContext, inventoryContext } from './deletion-context.ts';
import { buildKeyedChain } from './download-space.ts';
import { familyContextOf } from './local-models.ts';
import { recordEarlierInstallsOf } from './model-origin-backfill.ts';
import { keySetOf, sourceKeyOf } from './settings-source-keys.ts';
import { buildEndedDownloads } from './ended-downloads.ts';
import { endFailedInstallsOf } from './failed-installs.ts';
import { buildEnvironment, engineFolderHooks, engineWorks } from './environment.ts';
import { keepModelsRootListed } from './shared-engines.ts';
import { makeOldBuilds } from './old-builds.ts';
import { buildFolderFacts } from './folder-facts.ts';
import { buildMoves } from './folder-move.ts';
import { buildHelperHub } from './helper-hub.ts';
import { freshBudgetMb } from './hardware.ts';
import { buildLlmHub } from './llm-hub.ts';
import { buildLoraHub } from './lora-hub.ts';
import { buildModelDeletion } from './model-deletion.ts';
import { chainDownloads } from './model-download-queue.ts';
import { buildFitModels } from './models-list.ts';
import { buildModelFiles } from './model-files.ts';
import { modelRootsKey } from './model-roots.ts';
import { keepWholeVariantsFresh } from './model-presence.ts';
import { makeInstalledHeader } from './weights-header.ts';

import type { ActDownloads } from './act-downloads.ts';
import type { DownloadChain } from './download-space.ts';
import type { StudioConfig } from './config.ts';
import type { ActFiles } from '@onart/core';
import type { EngineSetup } from './engines.ts';
import type { EnvironmentContext, EnvironmentProcedures } from './environment.ts';
import type { OldBuilds } from './old-builds.ts';
import type { DiffusionHubContext, DiffusionHubRoutes } from './diffusion-hub.ts';
import type { EndedDownloadsRoutes } from './ended-downloads.ts';
import type { EntryThumb } from './entry-thumbs.ts';
import type { HelperHubRoutes } from './helper-hub.ts';
import type { LlmHubRoutes } from './llm-hub.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { LoraHubRoutes } from './lora-hub.ts';
import type { WiredLoras } from './loras.ts';
import type { ModelDeletionRoutes } from './model-deletion.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { SourceKeyCheck } from './settings-source-keys.ts';
import type { StorageContext } from './storage.ts';
import type { TemplateCatalog } from './template-catalog.ts';
import type { WiredLocalModels } from './local-models.ts';
import type { Stores } from './stores.ts';
import type { ChosenVariantsOf } from './submit-support.ts';
import type { ModelServicesOverrides } from './wire-overrides.ts';
import type { ActiveDownload, Manifest } from '@onart/contracts';
import type {
  AdapterRegistry,
  DecoderFacts,
  EventBus,
  FilePresence,
  GpuProbe,
  HubSwap,
  FolderFacts,
  MemoryProbe,
  MoveFolder,
  MoveGallery,
  ReadHardware,
  Scheduler,
  ThumbIndex,
} from '@onart/core';
import type { HelperWebOptions, StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What the model services are built from. */
export interface ServicesContext {
  /** The acts' file source over the chain; set by {@link buildModelServices} once the chain is built. */
  actFiles?: ActFiles | undefined;
  config: StudioConfig;
  layout: RuntimeLayout;
  settings: SettingsStore;
  stores: Stores;
  database: StudioDatabase;
  setup: EngineSetup;
  adapters: AdapterRegistry;
  scheduler: Scheduler;
  bus: EventBus;
  log: Logger;
  /** The LoRA side (`buildLoras`): the hub lists and judges the installed files through its catalog and seeds its hashes; the delete reads its rows. */
  loras: WiredLoras;
  /**
   * What a test brings in place of the real parts: the engine installer's runner and machine facts, the model roots, sources and
   * downloader, the Hugging Face side of both hubs (the LoRA and the LLM one share a client) and the undo window of a delete
   * The real ones otherwise.
   */
  overrides?: ModelServicesOverrides | undefined;
  /** The studio's llama-server runtime (`buildLlmRuntime`): the LLM hub lists and judges the installed files through it. */
  llm: WiredLlm;
  /** The GPU probe the LLM hub and the «Дифузія» catalog judge the fit against. */
  gpu: GpuProbe;
  /** The registry as the adapters wrote it (no `models.params` overlay): the «Дифузія» catalog lists these manifests. */
  registered: AdapterRegistry;
  /** The files a model loads (the studio's ONE `chosenVariants`). */
  chosenVariants: ChosenVariantsOf;
  /** The files of a manifest that are whole, as the studio last read the disk (no file system call): what the helper catalog's «Для: …» of a decoder judges which models are installed by. */
  cachedPresence: (manifest: Manifest) => FilePresence[];
  /** What the engine reported of held models' latents: the helper catalog says which installed models a preview decoder fits from it. */
  decoderFacts: DecoderFacts;
  /** The studio's ONE reader of the PC's hardware: the GPU memory the models' fit is judged against, and the torch build an install gets. */
  hardware: ReadHardware;
  /** The studio's ONE memory probe: the status, both fit-judging hubs and the variants' marks read it. */
  memory: MemoryProbe;
  /** Whether the engine holds a model now, read fresh: a change of the engine flags stops an engine that holds none. */
  engineHolds: () => Promise<boolean>;
  /** The catalog of templates (`makeTemplateCatalog`): the unbuilt rows, the refresh and the pictures of the entries built at run time. */
  templates?: TemplateCatalog | undefined;
  /** The model files of the user's own (`buildLocalModels`): scanned over the model roots, their rows and the reasons of those that cannot run. */
  localModels?: WiredLocalModels | undefined;
  /** Whether the engine in use has the GGUF node pack: the one flag of the studio (`ggufFlagOf`), shared with the local models. */
  gguf: () => boolean;
  /** Whether the engine in use has our nobg cut-out node (`nobgFlagOf`); absent: taken as there. */
  nobg?: (() => boolean) | undefined;
}

/** The long-running jobs of the model, hub and storage services that the router calls and shutdown stops. */
export interface ModelServices {
  /** The acts' files on the download chain: their rows, and the file source of the update and the engines' installs. */
  actDownloads: ActDownloads;
  /** `environment.*`. */
  environment: EnvironmentProcedures;
  /** `models.files | download | cancelDownload`. */
  modelFiles: ModelFilesRoutes;
  /** `loras.hubList | hubFacets | hubDetail | download | cancelDownload` and the thumbnail route. */
  loraHub: LoraHubRoutes;
  /** `llm.hubList | hubFacets | hubDetail | download | cancelDownload`. */
  llmHub: LlmHubRoutes;
  /** `helpers.list | facets | detail | download | cancel | openFolder`. */
  helperHub: HelperHubRoutes;
  /** `models.catalog | catalogFacets | detail`. */
  diffusionHub: DiffusionHubRoutes;
  /** `models.endedDownloads | dismissFailed | deleteLeftover`: the failed downloads and the `.part` leftovers. */
  endedDownloads: EndedDownloadsRoutes;
  /** `models.delete | deleteFile | undoDelete`, `llm.delete | undoDelete`, `loras.delete | undoDelete`. */
  deletion: ModelDeletionRoutes;
  /** `gallery.status | move`. */
  galleryMove: MoveGallery;
  /** `folders.status | move | cancel | room`: the move of the models and engine folders, beside the gallery's. */
  folderMove: MoveFolder;
  /** `settings.folders`: the sizes of the folders and the room of their drives; the weighing stops with the studio. */
  folders: FolderFacts;
  /** What the disk count reads beside the places: the deletes' own inventory of the model files, and whether an engine install, update or sync works. */
  disk: Pick<StorageContext, 'inventory' | 'engineBusy' | 'oldBuilds'>;
}

/**
 * Has the catalog of templates read the LoRA block of each model from its own installed file: at the start and whenever the files change
 * (a download that ended, a delete or restore, a change of the model folders), so a model's file read once keeps its block.
 */
const learnLoraMatches = (
  templates: ServicesContext['templates'],
  roots: ModelFilesRoutes['roots'],
  bus: Pick<EventBus, 'subscribe'>,
): void => {
  if (templates === undefined) {
    return;
  }
  templates.bindHeaders(makeInstalledHeader(roots));
  bus.subscribe((event) => {
    if (
      event.type === 'models.files' ||
      (event.type === 'models.download' && event.data.state === 'downloaded')
    ) {
      void templates.learnMatches();
    }
  });
  void templates.learnMatches();
};

/**
 * Has the model files of the user's own scanned off the request path: at the start, whenever the files change (a download that ended, a
 * delete or restore) and whenever the model folders change; a catalog read starts one too when the last is old.
 */
const keepLocalModelsFresh = (context: ServicesContext, roots: ModelFilesRoutes['roots']): void => {
  const { localModels } = context;
  if (localModels === undefined) {
    return;
  }
  localModels.bindRoots(roots);
  keepWholeVariantsFresh({
    bus: context.bus,
    cache: { refresh: () => localModels.scan() },
    rootsKey: () => modelRootsKey(context.settings.config()),
  });
  void localModels.scan();
};

/** What the «Дифузія» catalog is built from: the registered manifests, the files' presence, the probes and the shared client. */
const diffusionContext = (
  context: ServicesContext,
  shared: {
    client: DiffusionHubContext['client'];
    thumbs: ThumbIndex;
    entryThumb: EntryThumb;
    modelFiles: ModelFilesRoutes;
  },
): DiffusionHubContext => ({
  dataDir: context.config.dataDir,
  manifests: () => context.registered.list().map((adapter) => adapter.manifest),
  presence: (manifest) => shared.modelFiles.presence(manifest),
  chosenVariants: context.chosenVariants,
  budgetMb: freshBudgetMb(context.gpu, context.hardware),
  memory: context.memory,
  params: () => context.settings.config().models.params,
  client: shared.client,
  thumbs: shared.thumbs,
  entryThumb: shared.entryThumb,
  remoteThumbs: context.templates?.remoteThumbs,
  unbuilt: () => [...(context.templates?.unbuilt() ?? []), ...(context.localModels?.rows() ?? [])],
  localOf: (id) => context.localModels?.localOf(id),
  verifiedOf: (id) => context.localModels?.verifiedOf(id),
  installs: context.localModels,
  download: (targets) => shared.modelFiles.download({ targets: [...targets] }),
  templatesVersion: () => context.templates?.version() ?? COMFY_TEMPLATES_VERSION,
  onRead: () => {
    void context.templates?.refreshIfStale();
    context.localModels?.scanIfStale();
  },
  family: familyContextOf(context.templates, context.gguf, context.overrides?.hub?.minModelBytes),
  keySet: keySetOf(context.settings.config),
  onHubChanged: () => {
    context.bus.publish({ type: 'models.catalog-changed', data: {} });
  },
  retryMs: context.overrides?.hub?.retryMs,
});

/** The failed downloads and the `.part` leftovers of every catalog, over what the one chain holds now. */
const endedDownloadsOf = (
  bus: EventBus,
  hubs: Pick<ModelServices, 'modelFiles' | 'loraHub' | 'helperHub'>,
  downloads: () => ActiveDownload[],
): EndedDownloadsRoutes => buildEndedDownloads({ bus, ...hubs, active: downloads });

/** The helper-model catalog over the studio's one download chain and Hugging Face client. */
const helperHubOf = (
  context: ServicesContext,
  shared: Pick<HubShare, 'chain' | 'client' | 'thumbs'>,
): HelperHubRoutes => {
  return buildHelperHub({
    config: context.settings.config,
    dataDir: context.config.dataDir,
    database: context.database,
    bus: context.bus,
    log: context.log,
    ...shared,
    // the models that can run now, with the decoder each one's sharp preview needs (the same answer `models.list` gives)
    models: buildFitModels({
      adapters: context.adapters,
      presence: (manifest) => Promise.resolve(context.cachedPresence(manifest)),
      chosenVariants: context.chosenVariants,
      latestUserModel: () => undefined,
      decoderFacts: context.decoderFacts,
    }),
    overrides: context.overrides?.helpers,
    hub: context.overrides?.hub,
    nobg: context.nobg,
  });
};

/** The example pictures' fetch and timeout follow the helper catalog's web overrides: a test that stands a host in for OpenModelDB stands it in for the pictures too. */
const picturesOptions = (web: HelperWebOptions | undefined) => ({
  ...(web?.fetch === undefined ? {} : { fetch: web.fetch }),
  ...(web?.timeoutMs === undefined ? {} : { timeoutMs: web.timeoutMs }),
});

/** The one Hugging Face client of the hubs (one rate view, so the two fillers never overrun the limit together). */
const clientOf = (
  hub: NonNullable<ServicesContext['overrides']>['hub'],
  token: () => string | undefined,
) =>
  makeHfClient({
    token,
    ...(hub?.fetch === undefined ? {} : { fetch: hub.fetch }),
    ...(hub?.baseUrl === undefined ? {} : { baseUrl: hub.baseUrl }),
  });

/** The check a new key passes before the settings store it: a Hugging Face token only once the host's own `whoami` takes it. */
const keyCheckOf = (hub: NonNullable<ServicesContext['overrides']>['hub']): SourceKeyCheck => {
  const tokenCheck = makeHuggingFaceTokenCheck({
    ...(hub?.fetch === undefined ? {} : { fetch: hub.fetch }),
    ...(hub?.baseUrl === undefined ? {} : { baseUrl: hub.baseUrl }),
  });
  return (name, text) =>
    name === 'huggingface' ? tokenCheck(text) : Promise.resolve('accepted' as const);
};

/** What the two Hugging Face hubs share: the download chain, the client and the picture index. */
interface HubShare {
  chain: DownloadChain;
  client: ReturnType<typeof makeHfClient>;
  thumbs: ThumbIndex;
  entryThumb: EntryThumb;
}

/**
 * The model deletes' swap for each hub, read when a download needs it: the deletes are built after the hubs (they read the
 * downloads), so `bind` hands them over once they are.
 */
const lateSwaps = () => {
  let routes: ModelDeletionRoutes | undefined;
  const late = (hub: 'llm' | 'loras'): HubSwap => {
    const built = (): HubSwap => {
      if (routes === undefined) {
        throw new Error('a download asked for the swap before the model deletes were built');
      }
      return routes.swap[hub];
    };
    return { check: (name) => built().check(name), hold: (name) => built().hold(name) };
  };
  return {
    swap: { llm: late('llm'), loras: late('loras') },
    bind: (built: ModelDeletionRoutes): ModelDeletionRoutes => (routes = built),
  };
};

/** The LoRA hub and the LLM hub over the shared chain, client and pictures; `bind` hands them the model deletes once built. */
const buildHubs = (
  context: ServicesContext,
  { chain, client, thumbs, entryThumb }: HubShare,
): Pick<ModelServices, 'loraHub' | 'llmHub'> & {
  bind: (routes: ModelDeletionRoutes) => ModelDeletionRoutes;
} => {
  const swaps = lateSwaps();
  return {
    bind: swaps.bind,
    loraHub: buildLoraHub({
      config: context.settings.config,
      dataDir: context.config.dataDir,
      database: context.database,
      adapters: context.adapters,
      bus: context.bus,
      log: context.log,
      catalog: context.loras.catalog,
      chain,
      swap: swaps.swap.loras,
      client,
      thumbs,
      entryThumb,
      remoteThumbs: context.templates?.remoteThumbs,
      helperPictures: makeHelperPictures(picturesOptions(context.overrides?.helpers?.web)),
      overrides: context.overrides?.hub,
    }),
    llmHub: buildLlmHub({
      config: context.settings.config,
      dataDir: context.config.dataDir,
      bus: context.bus,
      log: context.log,
      gpu: context.gpu,
      llm: context.llm,
      memory: context.memory,
      client,
      thumbs,
      chain,
      swap: swaps.swap.llm,
      overrides: context.overrides?.hub,
    }),
  };
};

/** What the engine environment and the rebuild of a moved engine are built from: the live settings, the engine slot, the lane and the bus. */
const environmentContextOf = (context: ServicesContext): EnvironmentContext => ({
  settings: context.settings,
  layout: context.layout,
  setup: context.setup,
  scheduler: context.scheduler,
  bus: context.bus,
  log: context.log,
  hardware: context.hardware,
  llama: context.llm,
  files: context.actFiles,
  overrides: context.overrides?.installer,
  followPin: context.overrides?.followEnginePin,
});

/** What the disk count reads beside the places, and where an engine update hands the build it replaced. */
const diskOf = (
  context: ServicesContext,
  files: {
    modelFiles: ModelFilesRoutes;
    helperHub: HelperHubRoutes;
    downloads: () => ActiveDownload[];
  },
  oldBuilds: OldBuilds,
): ModelServices['disk'] => ({
  inventory: inventoryContext(context, files.modelFiles, files.helperHub, files.downloads),
  engineBusy: () => engineWorks(environmentContextOf(context)),
  oldBuilds,
});

/**
 * Builds the engine environment, the model files, the LoRA hub, the LLM hub, the «Дифузія» catalog and the gallery move over the
 * one set of stores. The model files and the three hubs share one download chain (one writer, one network pipe), one Hugging Face
 * client (one rate view, so the two fillers never overrun the limit together) and one picture index.
 */
export const buildModelServices = (context: ServicesContext): ModelServices => {
  const { config, settings, adapters, bus, log } = context;
  const { overrides = {} } = context;
  // the token and the key the user stored are read at each request: a change of one is in force at the next
  const hfToken = (): string | undefined => sourceKeyOf(settings.config(), 'huggingface');
  const chain = buildKeyedChain(settings, overrides.models?.downloader);
  const actDownloads = makeActDownloads({ chain, bus, log });
  const acting: ServicesContext = { ...context, actFiles: actDownloads.files };
  const client = clientOf(overrides.hub, hfToken);
  settings.bindKeyCheck(keyCheckOf(overrides.hub));
  const thumbs = makeThumbIndex();
  const entryThumb = overrides.hub?.entryThumb ?? templateThumb;
  const modelFiles = buildModelFiles({
    config: settings.config,
    dataDir: config.dataDir,
    adapters,
    bus,
    log,
    chain,
    chosenVariants: context.chosenVariants,
    gpuTotalMb: freshBudgetMb(context.gpu, context.hardware),
    computeCap: context.hardware.computeCap,
    memory: context.memory,
    llmCatalog: context.llm.catalog,
    origins: makeSqliteModelOrigins(context.database.db),
    overrides: overrides.models,
  });
  recordEarlierInstallsOf(context.localModels, modelFiles, log);
  context.templates?.bindInstalled(async (manifest) => {
    const answers = await Promise.all(
      modelFiles.roots().map((root) => modelRootAnswers(root.path)),
    );
    return (
      answers.includes(false) ||
      holdsAnyFile(await modelFiles.presence(manifest)) ||
      context.localModels?.usesFamily(manifest.id) === true
    );
  });
  keepLocalModelsFresh(context, () => modelFiles.roots());
  learnLoraMatches(context.templates, () => modelFiles.roots(), bus);
  const { loraHub, llmHub, bind } = buildHubs(context, { chain, client, thumbs, entryThumb });
  const oldBuilds = makeOldBuilds(bus, log);
  // the engine environment, with llama-server's reading for its status; its installs get their files through the chain
  const environment = buildEnvironment({ ...environmentContextOf(acting), oldBuilds });
  // `paths.engine` is live: the settings ask the slot to swap to the new folder's install once the queue is idle
  settings.bindEngine(engineFolderHooks(environment, acting));
  // the records of the folders this studio uses follow a live change of the models folder (a move, a typed folder), not the next start
  keepModelsRootListed(context);
  const helperHub = helperHubOf(context, { chain, client, thumbs });
  const downloads = () => chainDownloads({ modelFiles, loraHub, llmHub, helperHub, actDownloads });
  endFailedInstallsOf(context, modelFiles);
  return {
    actDownloads,
    environment,
    modelFiles,
    loraHub,
    llmHub,
    helperHub,
    diffusionHub: buildDiffusionHub(
      diffusionContext(context, { client, thumbs, entryThumb, modelFiles }),
    ),
    endedDownloads: endedDownloadsOf(bus, { modelFiles, loraHub, helperHub }, downloads),
    deletion: bind(buildModelDeletion(deletionContext(context, modelFiles, helperHub, downloads))),
    folders: buildFolderFacts({ settings, bus, log }, overrides.folderMeter),
    disk: diskOf(acting, { modelFiles, helperHub, downloads }, oldBuilds),
    ...buildMoves({
      ...acting,
      downloads,
      environment: environmentContextOf(acting),
      meter: overrides.folderMeter,
      files: overrides.moveFiles,
    }),
  };
};
