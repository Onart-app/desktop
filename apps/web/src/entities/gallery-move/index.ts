// The gallery-move entity: a folder move in progress (the gallery's, the models' or the engine's) and the status of each, with the
// words its progress and its failure show.

export {
  failedView,
  isCancellable,
  progressLine,
  progressValue,
  projectCount,
} from './move-view.ts';
export type { AnyMoveStatus } from './move-view.ts';
export { useFolderRoom, useFolderStatus, useGalleryMoving, useGalleryStatus } from './queries.ts';
