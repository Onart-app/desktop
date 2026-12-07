import type {
  ApiContract,
  StorageBuildRemoved,
  StorageEmptied,
  StorageRemoveBuildInput,
  StorageUsage,
} from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The use cases of the `storage` group: what takes the disk, and the one act of freeing it the studio makes itself. */
export interface StorageRoutes {
  /** `storage.usage`: the last count, answered at once. */
  storageUsage: () => Promise<StorageUsage>;
  /** `storage.emptyTrash`: every trashed frame deleted for good through the frames' purge. */
  emptyStorageTrash: () => Promise<StorageEmptied>;
  /** `storage.removeBuild`: an old engine build removed, after the act checks again that it may go. */
  removeStorageBuild: (input: StorageRemoveBuildInput) => Promise<StorageBuildRemoved>;
}

/** The handlers of the `storage` group; `createRouter` spreads them into the router. */
export const storageRouter = (os: Implementer, deps: StorageRoutes) => ({
  storage: {
    usage: os.storage.usage.handler(() => deps.storageUsage()),
    emptyTrash: os.storage.emptyTrash.handler(() => deps.emptyStorageTrash()),
    removeBuild: os.storage.removeBuild.handler(({ input }) => deps.removeStorageBuild(input)),
  },
});
