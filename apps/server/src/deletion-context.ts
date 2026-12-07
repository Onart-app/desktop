import { decoderOfModel } from './preview-decoders.ts';

import type { HelperHubRoutes } from './helper-hub.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { ServicesContext } from './model-services.ts';
import type { ActiveDownload } from '@onart/contracts';

/**
 * What the catalogs know of the model files: the stores, the catalogs, the model-file routes and the studio's one download chain
 * (what is queued is a user of what it shares). The deletes and the disk count both read the files through it.
 */
export const inventoryContext = (
  context: ServicesContext,
  modelFiles: ModelFilesRoutes,
  helperHub: HelperHubRoutes,
  downloads: () => ActiveDownload[],
) => ({
  config: context.settings.config,
  stores: context.stores,
  modelFiles,
  loras: context.loras,
  llm: context.llm,
  helpers: helperHub,
  downloads,
  decoderOfModel: decoderOfModel(context.adapters, context.decoderFacts),
});

/** What the deletes of downloaded files are built from: the inventory's context and the studio's own surroundings. */
export const deletionContext = (
  context: ServicesContext,
  modelFiles: ModelFilesRoutes,
  helperHub: HelperHubRoutes,
  downloads: () => ActiveDownload[],
) => ({
  ...inventoryContext(context, modelFiles, helperHub, downloads),
  dataDir: context.config.dataDir,
  bus: context.bus,
  log: context.log,
  adapters: context.adapters,
  settings: context.settings,
  localModels: context.localModels,
  overrides: context.overrides?.deletion,
});
