// The frames module: frames and imported assets, their names, keys and files.
export { makeFrameActions } from './application/change-frames.ts';
export type { PurgeFrames } from './application/purge-frames.ts';
export type { DuplicateFrames } from './application/duplicate-frames.ts';
export type { CropFrame } from './application/crop-frame.ts';
export { makeCropCanvas } from './application/crop-canvas.ts';
export type { PrepareCropCanvas } from './application/crop-canvas.ts';
export { planCrop } from './domain/crop-plan.ts';
export type {
  CommentFrame,
  FavoriteFrames,
  MoveFrames,
  ArrangeFrames,
  OrderFrames,
  RestoreFrames,
  TrashFrames,
  VoteFrames,
} from './application/change-frames.ts';
export { makeFrameBytes, makeRefBytes } from './application/frame-bytes.ts';
export type { RefBytes } from './application/frame-bytes.ts';
export {
  assertActiveFrame,
  isSessionProject,
  markedFrame,
  needFrame,
  refuseInactive,
} from './application/frame-lookup.ts';
export { makeSessionPictures } from './application/session-pictures.ts';
export type { SessionPictures } from './application/session-pictures.ts';
export { makeGetAsset, makeGetFrame, makeListFrames } from './application/get-frame.ts';
export { makeListPicks } from './application/list-picks.ts';
export type { ListPicks } from './application/list-picks.ts';
export type { GetAsset, GetFrame, ListFrames } from './application/get-frame.ts';
export type { QueryTerm } from './domain/frame-query.ts';
export { EXPORT_FORMATS, makeExportFrame } from './application/export-frame.ts';
export type { ExportFormat, ExportFrame } from './application/export-frame.ts';
export { makeGetPreview, makePreviewEncodes } from './application/get-preview.ts';
export type { GetPreview, PreviewEncodes } from './application/get-preview.ts';
export { makeImportAsset, makeUploadAsset } from './application/import-asset.ts';
export type { ImportAsset, UploadAsset } from './application/import-asset.ts';
export { makeImportFrames } from './application/import-frames.ts';
export type { ImportFrames } from './application/import-frames.ts';
export { makeImportLock } from './application/import-lock.ts';
export type { ImportLock } from './application/import-lock.ts';
export type {
  AssetMove,
  AssetRepository,
  FrameBytes,
  FrameFiles,
  FrameFilter,
  FrameRepository,
  FileRevealer,
  ImageInfo,
  ImageResizer,
  ImageTranscoder,
  ContactSheets,
  SheetRequest,
  PickJournal,
  PickJournalEntry,
} from './application/ports.ts';
export type { RelocationDeps } from './application/relocate-frames.ts';
export { makeFollowRefs, makeResolveFollowing } from './application/follow-refs.ts';
export type { FollowRefs } from './application/follow-refs.ts';
export { makeResolveImages } from './application/resolve-images.ts';
export type { ResolveImages } from './application/resolve-images.ts';
export { makeDragFile } from './application/drag-frame.ts';
export type { DragFile } from './application/drag-frame.ts';
export { makeRevealFrame } from './application/reveal-frame.ts';
export type { RevealFrame } from './application/reveal-frame.ts';
export { takeCachedMain } from './application/cached-main.ts';
export type { CachedMainDeps } from './application/cached-main.ts';
export { makeFrameLock } from './application/frame-lock.ts';
export { makeListVersions, makeSetMain } from './application/set-main.ts';
export type { ListVersions, SetMainFrame } from './application/set-main.ts';
export { makeSaveFrame } from './application/save-frame.ts';
export type { SaveFrame } from './application/save-frame.ts';
export { sheetGrid } from './domain/sheet-grid.ts';
export type { SheetGrid } from './domain/sheet-grid.ts';
export { frameKey, helperFilesOf, postProcessKey } from './domain/frame-key.ts';
export { childBaseName, joinWindows, modelShortName, upscaleSuffix } from './domain/frame-name.ts';
export { toPickFrame } from './domain/pick-frame.ts';
export { PREVIEW_SIZES, parsePreviewSize } from './domain/preview.ts';
export { isSealedFrame } from './domain/session-frame.ts';
export type { PreviewSize } from './domain/preview.ts';
export { makeEndEmptyTombstones, SOFT_TOMBSTONE_KEEP_MS } from './application/end-tombstones.ts';
export type { TrashDisk } from './application/ports.ts';
export { makeReconcileMoves } from './application/reconcile-moves.ts';
export { makeKeepJournal } from './application/keep-journal.ts';
export type { TrashPlaces } from './domain/trash-path.ts';
export {
  frameIdsOf,
  makeClearFolders,
  makeFilesOutOfReach,
  makeMoveAssets,
  makeMoveOut,
  ownRefCount,
  projectHolds,
} from './application/workspace-parts.ts';
export {
  makeAddCollection,
  makeDeleteCollection,
  makeListCollections,
  makePutInCollection,
  makeRenameCollection,
  makeTakeFromCollection,
} from './application/collections.ts';
export type {
  AddCollection,
  ChangeCollectionFrames,
  CollectionDeps,
  DeleteCollection,
  ListCollections,
  RenameCollection,
} from './application/collections.ts';
export type { CollectionRepository } from './application/ports.ts';
