import { authored, isLead, seesNormalOnly } from '../http/remote-guard.ts';
import { ifNotLoadedOf } from './memory-router.ts';

import type { ApiContract, FrameAreas, FramesAreasInput } from '@onart/contracts';
import type {
  CommentFrame,
  CropFrames,
  FavoriteFrames,
  GetFrame,
  ImportAsset,
  ImportFrames,
  ListFrames,
  ListVersions,
  DuplicateFrames,
  makeFrameActions,
  MoveFrames,
  ArrangeFrames,
  OrderFrames,
  PurgeFrames,
  RestoreFrames,
  RevealFrame,
  SetMainFrame,
  DragFile,
  TrashFrames,
  UploadAsset,
  VoteFrames,
} from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the frame and asset handlers call. */
export interface FrameRoutes {
  /** `assets.import`: a file of the PC becomes a ref. */
  importAsset: ImportAsset;
  /** `assets.upload`: the same from bytes, open to a phone guest. */
  uploadAsset: UploadAsset;
  /** `frames.import`: the user's own pictures become frames, open to a phone guest. */
  importFrames: ImportFrames;
  getFrame: GetFrame;
  listFrames: ListFrames;
  /** `frames.versions`: the history of a frame's card. */
  listVersions: ListVersions;
  /** `frames.areas`: the pictures a development studio kept of a frame's area passes (PC-only). */
  listAreaPictures: (input: FramesAreasInput) => Promise<FrameAreas>;
  revealFrame: RevealFrame;
  dragFile: DragFile;
  /** `frames.vote` / `trash` / `restore` and `frames.comment`. */
  voteFrames: VoteFrames;
  /** `frames.favorite`. */
  favoriteFrames: FavoriteFrames;
  trashFrames: TrashFrames;
  restoreFrames: RestoreFrames;
  /** `frames.move`: frames into another project, open to a phone guest like `trash`. */
  moveFrames: MoveFrames;
  /** `frames.duplicate`: a copy of each frame beside it, open to a phone guest (ids only, no path). */
  duplicateFrames: DuplicateFrames;
  /**
   * `frames.crop`: a rectangle of a frame as a child frame beside it, at once, or a queued job that draws it (a margin, a redraw);
   * open to a phone guest (an id and a rectangle).
   */
  cropFrame: CropFrames;
  /** `frames.order`: a place in the project's own order, open to a phone guest. */
  orderFrames: OrderFrames;
  /** `frames.arrange`: the whole order of a project's frames, open to a phone guest. */
  arrangeFrames: ArrangeFrames;
  /** `frames.purge`: delete trashed frames' files for good (PC-only). */
  purgeFrames: PurgeFrames;
  commentFrame: CommentFrame;
  /** `frames.setMain`: a version becomes its card's main, open to a phone guest. */
  setMainFrame: SetMainFrame;
  /** `frames.detach`: a version leaves its card as an image of its own, open to a phone guest. */
  detachFrame: ReturnType<typeof makeFrameActions>['detachFrame'];
}

/**
 * The handlers of the `assets` and `frames` groups: each only calls its use case; `createRouter`
 * spreads them into the router. The two upload procedures read their `File`s into bytes.
 */
export const frameRouter = (os: Implementer, deps: FrameRoutes) => ({
  assets: {
    import: os.assets.import.handler(({ input }) => deps.importAsset(input)),
    upload: os.assets.upload.handler(async ({ input }) =>
      deps.uploadAsset({
        projectId: input.projectId,
        name: input.file.name,
        bytes: new Uint8Array(await input.file.arrayBuffer()),
      }),
    ),
  },
  frames: {
    get: os.frames.get.handler(({ input }) => deps.getFrame(input)),
    list: os.frames.list.handler(({ input, context }) =>
      deps.listFrames({ ...input, normalOnly: seesNormalOnly(context) }),
    ),
    versions: os.frames.versions.handler(({ input }) => deps.listVersions(input)),
    areas: os.frames.areas.handler(({ input }) => deps.listAreaPictures(input)),
    setMain: os.frames.setMain.handler(({ input, context }) =>
      deps.setMainFrame(authored(input, context)),
    ),
    detach: os.frames.detach.handler(({ input, context }) =>
      deps.detachFrame(authored(input, context)),
    ),
    import: os.frames.import.handler(async ({ input, context }) =>
      deps.importFrames({
        projectId: input.projectId,
        threadId: input.threadId,
        author: authored(input, context).author ?? 'user',
        files: await Promise.all(
          input.files.map(async (file) => ({
            name: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          })),
        ),
      }),
    ),
    reveal: os.frames.reveal.handler(({ input }) => deps.revealFrame(input)),
    dragFile: os.frames.dragFile.handler(({ input }) => deps.dragFile(input)),
    vote: os.frames.vote.handler(({ input, context }) => deps.voteFrames(authored(input, context))),
    favorite: os.frames.favorite.handler(({ input, context }) =>
      deps.favoriteFrames(authored(input, context)),
    ),
    trash: os.frames.trash.handler(({ input, context }) =>
      deps.trashFrames(authored(input, context)),
    ),
    restore: os.frames.restore.handler(({ input, context }) =>
      deps.restoreFrames(authored(input, context)),
    ),
    move: os.frames.move.handler(({ input, context }) => deps.moveFrames(authored(input, context))),
    duplicate: os.frames.duplicate.handler(({ input }) => deps.duplicateFrames(input)),
    crop: os.frames.crop.handler(({ input, context }) =>
      deps.cropFrame(authored(input, context), {
        agent: !isLead(context),
        ifNotLoaded: ifNotLoadedOf(context),
      }),
    ),
    order: os.frames.order.handler(({ input }) => deps.orderFrames(input)),
    arrange: os.frames.arrange.handler(({ input }) => deps.arrangeFrames(input)),
    purge: os.frames.purge.handler(({ input }) => deps.purgeFrames(input)),
    comment: os.frames.comment.handler(({ input, context }) =>
      deps.commentFrame(authored(input, context)),
    ),
  },
});
