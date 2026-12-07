import type { ApiContract } from '@onart/contracts';
import type { EnvironmentProcedures } from '../environment.ts';
import type { MoveFolder, MoveGallery } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the model services' handlers call. */
export interface ModelServicesRoutes {
  /** `environment.status | install | sync | cancel`. */
  environment: EnvironmentProcedures;
  /** `gallery.status | move | room`. */
  galleryMove: MoveGallery;
  /** `folders.status | move | cancel | room`: the models and engine folders' move. */
  folderMove: MoveFolder;
}

/**
 * The handlers of the `environment` and `gallery` groups: each only calls its
 * use case; `createRouter` spreads them into the router.
 */
export const modelServicesRouter = (os: Implementer, deps: ModelServicesRoutes) => ({
  environment: {
    status: os.environment.status.handler(() => deps.environment.status()),
    install: os.environment.install.handler(({ input }) => deps.environment.install(input?.engine)),
    sync: os.environment.sync.handler(({ input }) => deps.environment.sync(input?.engine)),
    cancel: os.environment.cancel.handler(({ input }) => deps.environment.cancel(input?.engine)),
  },
  gallery: {
    status: os.gallery.status.handler(() => deps.galleryMove.status()),
    room: os.gallery.room.handler(({ input }) => deps.galleryMove.room(input)),
    move: os.gallery.move.handler(({ input }) => deps.galleryMove.move(input)),
  },
  folders: {
    status: os.folders.status.handler(() => deps.folderMove.status()),
    room: os.folders.room.handler(({ input }) => deps.folderMove.room(input)),
    move: os.folders.move.handler(({ input }) => deps.folderMove.move(input)),
    cancel: os.folders.cancel.handler(() => deps.folderMove.cancel()),
  },
});
