import type { HttpsRoutes } from '../https-status.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `https` group: each only calls its use case. */
export const httpsRouter = (os: Implementer, deps: HttpsRoutes) => ({
  https: {
    status: os.https.status.handler(() => deps.https.status()),
  },
});
