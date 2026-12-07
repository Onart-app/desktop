import { actorOf, isLead, seesNormalOnly } from '../http/remote-guard.ts';

import type { LlmHubRoutes } from '../llm-hub.ts';
import type { LlmServerRoutes } from '../llm-runtime.ts';
import type { Acts } from '../memory-acts.ts';
import type { ModelDeletionRoutes } from '../model-deletion.ts';
import type { ApiContract, LlmCancelInput, LlmCancelResult } from '@onart/contracts';
import type { ListLlmModels } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `llm` handlers call. */
export interface LlmRoutes {
  /** `llm.models`: the ids the configured external OpenAI-compatible server lists. */
  listLlmModels: ListLlmModels;
  /**
   * `llm.cancel`: takes an LLM task off the queue (`scheduler.cancelLease`); for an agent (`asAgent`) a task of the anonymous
   * session counts as unknown (`cancelled: false`).
   */
  cancelLlmTask: (input: LlmCancelInput, asAgent: boolean) => LlmCancelResult;
  /** `llm.hubList | hubFacets | hubDetail | download | cancelDownload`. */
  llmHub: LlmHubRoutes;
  /** `llm.installed | server | openFolder` and `restart` (the memory's `restartHelper`). */
  llmServer: LlmServerRoutes & Pick<Acts, 'restartHelper'>;
  /** `llm.delete | deleteFile | undoDelete`. */
  deletion: ModelDeletionRoutes;
}

/**
 * The handlers of the `llm` group: each only calls a use case. `restart` is a load of the memory,
 * asked as the caller: the user when the SPA or the tray asks, an agent for any other client.
 */
export const llmRouter = (os: Implementer, deps: LlmRoutes) => ({
  llm: {
    models: os.llm.models.handler(({ signal }) => deps.listLlmModels(signal)),
    cancel: os.llm.cancel.handler(({ input, context }) =>
      deps.cancelLlmTask(input, seesNormalOnly(context)),
    ),
    hubList: os.llm.hubList.handler(({ input }) => deps.llmHub.hubList(input)),
    hubFacets: os.llm.hubFacets.handler(({ input }) => deps.llmHub.hubFacets(input)),
    hubDetail: os.llm.hubDetail.handler(({ input }) => deps.llmHub.hubDetail(input)),
    download: os.llm.download.handler(({ input }) => deps.llmHub.download(input)),
    cancelDownload: os.llm.cancelDownload.handler(({ input }) => deps.llmHub.cancelDownload(input)),
    installed: os.llm.installed.handler(() => deps.llmServer.installed()),
    server: os.llm.server.handler(() => deps.llmServer.server()),
    restart: os.llm.restart.handler(({ context }) =>
      deps.llmServer.restartHelper(actorOf(context)),
    ),
    openFolder: os.llm.openFolder.handler(({ input }) => deps.llmServer.openFolder(input)),
    delete: os.llm.delete.handler(({ input, context }) =>
      deps.deletion.llm.delete(input, isLead(context)),
    ),
    deleteFile: os.llm.deleteFile.handler(({ input, context }) =>
      deps.deletion.llm.deleteFile(input, isLead(context)),
    ),
    undoDelete: os.llm.undoDelete.handler(({ input }) => deps.deletion.llm.undoDelete(input)),
  },
});
