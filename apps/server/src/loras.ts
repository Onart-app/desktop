import { join } from 'node:path';

import {
  describeModel,
  makeListLoras,
  makeLoraBriefs,
  makeLoraCatalog,
  makeLoraRecommended,
  makeOpenLoraFolder,
  makeSetLoraTriggerWords,
} from '@onart/core';
import {
  makeFolderOpener,
  makeHubCacheFiles,
  makeLoraFiles,
  makeLoraHashFile,
  makeSqliteLoraOrigins,
  makeSqliteLoraTriggers,
  systemClock,
} from '@onart/infra';

import { loraDropFolder, loraFolders } from './model-roots.ts';

import type { StudioConfig } from './config.ts';
import type {
  AdapterRegistry,
  FolderOpener,
  ListLoras,
  LoraBriefSource,
  LoraCatalog,
  LoraOriginStore,
  LoraRecommended,
  LoraTriggerStore,
} from '@onart/core';
import type { OpenLoraFolder, SetLoraTriggerWords } from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * What a test may replace in the LoRA side: the folders scanned, the drop folder and the
 * opener. By default the real model folders and Explorer — a test must never use those.
 */
export interface LoraOverrides {
  folders?: string[];
  dropFolder?: string;
  opener?: FolderOpener;
}

/** The router's LoRA use cases. */
interface LoraRoutes {
  listLoras: ListLoras;
  loraRecommended: LoraRecommended;
  openLoraFolder: OpenLoraFolder;
  setLoraTriggerWords: SetLoraTriggerWords;
}

/** The LoRA side wired: the catalog (generation resolves LoRAs through it) and the API use cases. */
export interface WiredLoras {
  catalog: LoraCatalog;
  /** What the prompt helper reads about the LoRAs of a draft: triggers and card notes. */
  briefs: LoraBriefSource;
  /** Where downloaded files came from (`lora_origins`): the delete reads and ends them. */
  origins: LoraOriginStore;
  /** The user's trigger words per LoRA name (`lora_trigger_words`): the delete ends the words of a deleted file. */
  triggers: LoraTriggerStore;
  routes: LoraRoutes;
}

/**
 * Wires the LoRA catalog over the read-only file side, the hash cache (`<data-dir>\cache\
 * loras.json`), the trigger-word table and the origins of downloaded files (`lora_origins`), plus the three use cases of the `loras` group
 *
 */
export const buildLoras = (context: {
  /** The config now in force, read at each use: a model folder added by `settings.set` shows at once. */
  config: () => StudioConfig;
  dataDir: string;
  database: StudioDatabase;
  adapters: AdapterRegistry;
  log: Logger;
  overrides?: LoraOverrides | undefined;
}): WiredLoras => {
  const { config, dataDir, database, adapters, log, overrides = {} } = context;
  const origins = makeSqliteLoraOrigins(database.db);
  const triggers = makeSqliteLoraTriggers(database.db, systemClock);
  const catalog = makeLoraCatalog({
    files: makeLoraFiles(),
    hashes: makeLoraHashFile(join(dataDir, 'cache', 'loras.json')),
    triggers,
    origins,
    folders: () => overrides.folders ?? loraFolders(config()),
    onHashError: (error, path) => {
      log.child({ module: 'loras' }).warn({ err: error, path }, 'cannot hash a LoRA');
    },
  });
  const manifests = (id: string) => adapters.get(id)?.manifest;
  const cache = makeHubCacheFiles(join(dataDir, 'cache', 'hub'));
  return {
    catalog,
    origins,
    triggers,
    briefs: makeLoraBriefs({ catalog, manifests, origins, cache }),
    routes: {
      listLoras: makeListLoras({ catalog, manifests }),
      loraRecommended: makeLoraRecommended({
        catalog,
        manifests,
        origins,
        cache,
        describe: describeModel,
      }),
      openLoraFolder: makeOpenLoraFolder({
        opener: overrides.opener ?? makeFolderOpener(),
        dropFolder: overrides.dropFolder ?? loraDropFolder(config()),
      }),
      setLoraTriggerWords: makeSetLoraTriggerWords({ catalog }),
    },
  };
};
