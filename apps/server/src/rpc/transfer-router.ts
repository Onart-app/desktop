import type { TransferRoutes } from '../transfer.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `transfer` group; `createRouter` spreads them into the router. */
export const transferRouter = (os: Implementer, deps: TransferRoutes) => ({
  transfer: {
    exportSettings: os.transfer.exportSettings.handler(({ input }) => deps.exportSettings(input)),
    previewSettings: os.transfer.previewSettings.handler(({ input }) =>
      deps.previewSettings(input),
    ),
    importSettings: os.transfer.importSettings.handler(({ input }) => deps.importSettings(input)),
    galleryContents: os.transfer.galleryContents.handler(() => deps.galleryContents()),
    exportGallery: os.transfer.exportGallery.handler(({ input }) => deps.exportGallery(input)),
    previewGallery: os.transfer.previewGallery.handler(({ input }) => deps.previewGallery(input)),
    importGallery: os.transfer.importGallery.handler(({ input }) => deps.importGallery(input)),
    status: os.transfer.status.handler(() => deps.transferStatus()),
    cancel: os.transfer.cancel.handler(() => deps.cancelTransfer()),
  },
});
