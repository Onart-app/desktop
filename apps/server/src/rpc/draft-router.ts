import type { DraftRoutes } from '../draft.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `draft` group: each only calls its use case; `createRouter` spreads them into the router. */
export const draftRouter = (os: Implementer, deps: DraftRoutes) => ({
  draft: {
    get: os.draft.get.handler(({ input }) => deps.getDraft(input)),
    set: os.draft.set.handler(({ input }) => deps.setDraft(input)),
  },
});
