import { AppError } from '@onart/contracts';

import { isLead } from '../http/remote-guard.ts';
import { chainDownloads } from '../model-download-queue.ts';

import type { ActDownloads } from '../act-downloads.ts';
import type { DiffusionHubRoutes } from '../diffusion-hub.ts';
import type { EndedDownloadsRoutes } from '../ended-downloads.ts';
import type { HelperHubRoutes } from '../helper-hub.ts';
import type { LlmHubRoutes } from '../llm-hub.ts';
import type { LoraHubRoutes } from '../lora-hub.ts';
import type { ModelDeletionRoutes } from '../model-deletion.ts';
import type { ModelFilesRoutes } from '../model-files.ts';
import type {
  ApiContract,
  ModelInfo,
  ModelListInput,
  ModelRevealFileInput,
  PathPair,
} from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `models` handlers call. */
export interface ModelsRoutes {
  /** `models.list`: a model once its chosen files are all here, or with `missing` whatever they are. */
  listModels: (input?: ModelListInput) => Promise<ModelInfo[]>;
  /** `models.files | download | cancelDownload` and `openFolder`. */
  modelFiles: ModelFilesRoutes;
  /** The LoRA, GGUF and helper queues `models.downloads` lists beside the model files' own. */
  loraHub: LoraHubRoutes;
  llmHub: LlmHubRoutes;
  helperHub: HelperHubRoutes;
  /** The acts' files on the chain (the update's installers, the engines' archives and zips), which `models.downloads` lists too. */
  actDownloads: ActDownloads;
  /** `models.catalog | catalogFacets | detail`. */
  diffusionHub: DiffusionHubRoutes;
  /** `models.endedDownloads | dismissFailed | deleteLeftover`: the failed downloads and the `.part` leftovers. */
  endedDownloads: EndedDownloadsRoutes;
  /** `models.delete | deleteFile | undoDelete`. */
  deletion: ModelDeletionRoutes;
  /** `models.revealFile`: Explorer on one model file of any local catalog, selected. */
  revealFile: (input: ModelRevealFileInput) => Promise<{ path: PathPair }>;
}

/**
 * The handlers of the `models` group: each only calls a use case. `catalog`, `catalogFacets` and `detail` are
 * the «Дифузія» catalog, open to any host (they change nothing); `download`, `cancelDownload` and the deletes stay local.
 */
export const modelsRouter = (os: Implementer, deps: ModelsRoutes) => ({
  models: {
    list: os.models.list.handler(({ input }) => deps.listModels(input)),
    files: os.models.files.handler(({ input }) => deps.modelFiles.files(input)),
    catalog: os.models.catalog.handler(({ input }) => deps.diffusionHub.catalog(input)),
    catalogFacets: os.models.catalogFacets.handler(({ input }) =>
      deps.diffusionHub.catalogFacets(input),
    ),
    detail: os.models.detail.handler(({ input }) => deps.diffusionHub.detail(input)),
    downloads: os.models.downloads.handler(() => ({
      downloads: chainDownloads(deps),
    })),
    endedDownloads: os.models.endedDownloads.handler(() => deps.endedDownloads.list()),
    dismissFailed: os.models.dismissFailed.handler(({ input }) =>
      deps.endedDownloads.dismissFailed(input),
    ),
    deleteLeftover: os.models.deleteLeftover.handler(({ input }) =>
      deps.endedDownloads.deleteLeftover(input),
    ),
    download: os.models.download.handler(({ input }) => deps.modelFiles.download(input)),
    install: os.models.install.handler(({ input }) => deps.diffusionHub.install(input)),
    cancelDownload: os.models.cancelDownload.handler(({ input }) =>
      deps.modelFiles.cancelDownload(input),
    ),
    // a model or a file he placed by hand goes only for his own client (the window on the PC, or a device holding the right
    // «Моделі», which the door has checked): an agent is refused
    delete: os.models.delete.handler(({ input, context }) =>
      deps.deletion.models.delete(input, isLead(context)),
    ),
    deleteFile: os.models.deleteFile.handler(({ input, context }) =>
      deps.deletion.models.deleteFile(input, isLead(context)),
    ),
    undoDelete: os.models.undoDelete.handler(({ input }) => deps.deletion.models.undoDelete(input)),
    openFolder: os.models.openFolder.handler(({ input }) => deps.modelFiles.openFolder(input)),
    // a control of the user's window: the file's path never reaches an agent
    revealFile: os.models.revealFile.handler(({ input, context }) => {
      if (!isLead(context)) {
        throw new AppError('FORBIDDEN', 'Showing a model file is a control of the user’s window');
      }
      return deps.revealFile(input);
    }),
  },
});
