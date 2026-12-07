import { isLead } from '../http/remote-guard.ts';

import type { HelperHubRoutes } from '../helper-hub.ts';
import type { ModelDeletionRoutes } from '../model-deletion.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `helpers` handlers call. */
export interface HelpersRoutes {
  /** `helpers.list | facets | detail | download | cancel | openFolder`. */
  helperHub: HelperHubRoutes;
  /** `helpers.delete | undoDelete` come from the deletes of the other catalogs (`deletion.helpers`). */
  deletion: ModelDeletionRoutes;
}

/**
 * The handlers of the `helpers` group: each only calls a use case. The lists are open to any host (they change nothing);
 * the downloads, the folder and the deletes stay local. No handler picks a model: the pick is `settings.set`'s.
 */
export const helpersRouter = (os: Implementer, deps: HelpersRoutes) => ({
  helpers: {
    list: os.helpers.list.handler(({ input }) => deps.helperHub.list(input)),
    facets: os.helpers.facets.handler(({ input }) => deps.helperHub.facets(input)),
    detail: os.helpers.detail.handler(({ input }) => deps.helperHub.detail(input)),
    download: os.helpers.download.handler(({ input }) => deps.helperHub.download(input)),
    cancel: os.helpers.cancel.handler(({ input }) => deps.helperHub.cancel(input)),
    openFolder: os.helpers.openFolder.handler(({ input }) => deps.helperHub.openFolder(input)),
    delete: os.helpers.delete.handler(({ input, context }) =>
      deps.deletion.helpers.delete(input, isLead(context)),
    ),
    undoDelete: os.helpers.undoDelete.handler(({ input }) =>
      deps.deletion.helpers.undoDelete(input),
    ),
  },
});
