import type { CollectionRoutes } from '../collections.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `collections` group: each only calls its use case; `createRouter` spreads them into the router. */
export const collectionsRouter = (os: Implementer, deps: CollectionRoutes) => ({
  collections: {
    list: os.collections.list.handler(({ input }) => deps.listCollections(input)),
    add: os.collections.add.handler(({ input }) => deps.addCollection(input)),
    rename: os.collections.rename.handler(({ input }) => deps.renameCollection(input)),
    delete: os.collections.delete.handler(({ input }) => deps.deleteCollection(input)),
    put: os.collections.put.handler(({ input }) => deps.putInCollection(input)),
    take: os.collections.take.handler(({ input }) => deps.takeFromCollection(input)),
  },
});
