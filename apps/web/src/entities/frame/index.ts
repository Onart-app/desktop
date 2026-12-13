// The frame entity: the SPA's cache of frames, turns and jobs, the frame store of the user's intents and the words a job
// or a frame shows. The gallery, the preview and the parameters panel read it; the events patch it.

export {
  applyFrameChanges,
  followUpdatedFrames,
  putChangedFrames,
  cachedFrame,
  invalidateFrames,
  putCreatedFrame,
  swapMain,
} from './cache.ts';
export { isOwnSeed, patchJobs } from './cache-jobs.ts';
export { useFrameStore } from './frame-store.ts';
export type { FrameIntent } from './frame-store.ts';
export { madeMaskUrl, MASK_CIRCLE, maskFileUrl, rememberMask } from './mask-memory.ts';
export { isMaskedFrame, maskHasEdits, maskRunsDefaults } from './mask.ts';
export type { MaskRef } from './mask.ts';
export { COMPARED_FRAMES, heirAfterRemoval, openTarget } from './selection.ts';
export type { OpenTarget } from './selection.ts';
export { hasParams, isProcedureMode } from './params.ts';
export { requestSourceFrameOf, requestSourceOf } from './request-source.ts';
export type { RequestSource } from './request-source.ts';
export { detailPicturesOf, leftOutNote } from './detail-pictures.ts';
export { uploadWholeMask } from './whole-mask.ts';
export { canHoldTransparency } from './transparency.ts';
export { tilePreviewUrl } from './preview.ts';
export { authorLabel, promptLines } from './turn-labels.ts';
export {
  detailRequest,
  frameAspect,
  refineModeOf,
  refinePlanOf,
  refineProfileOf,
  refineRequestOf,
} from '@onart/contracts';
export {
  useActiveJobs,
  useFramesInUse,
  useEngineState,
  useFramePages,
  useFrameRecords,
  useLlmTasks,
  useQueuePaused,
  useTurnPages,
} from './queries.ts';
export type { FrameFilter, FrameRecord } from './queries.ts';
export {
  cancelJobWord,
  countLabel,
  failedJobLine,
  helperPausedWord,
  jobFailedWord,
  jobLine,
  jobFailureWord,
  jobCount,
  jobStateLabel,
  jobStateWord,
  postprocessName,
  skipJobWord,
} from './job-labels.ts';
export { skipOffered } from './skip-window.ts';
export type { JobCount } from './job-labels.ts';
export type { JobWordContext } from './job-labels.ts';
export { inQueueOrder, pendingEntries, placed, requestTotal, workOf } from './pending-entries.ts';
export type { PendingEntry } from './pending-entries.ts';
export { PROCEDURE_KINDS, VERSION_WORDS, versionKindWord } from './version-words.ts';
export { chainOf, workCell } from './chain.ts';
export {
  splitBySize,
  UPSCALE_SCALES,
  upscaleBlock,
  upscaleLongSide,
  upscaleWord,
} from './upscale-size.ts';
export { whiteFactOf } from './white-fact.ts';
export type { WhiteFact } from './white-fact.ts';
export {
  cachedCardRows,
  isDrawingJob,
  liveVersions,
  loadCardRows,
  newestLanded,
  newestVersion,
  useCardVersions,
  useHoveredRows,
  useNewestLanded,
} from './versions.ts';
export { isGenerateItem, isImportItem } from './feed.ts';
export { useNoteSignal } from './note-signal.ts';
export { useVersionSignal } from './version-signal.ts';
export {
  frameFileName,
  frameNames,
  frameTip,
  revivableName,
  trashSource,
  jobCard,
  loraLabel,
  numberLabel,
  PARAM_LABEL,
  sizeChip,
  sizeLabel,
  stepsLabel,
} from './frame-params.ts';
export type { FrameCard, InfoNames, TipRequest } from './frame-params.ts';
export { longSideLabel, longSideOf } from './frame-size.ts';
export { useHoveredFrame } from './hovered-frame.ts';
export { markedFrame } from './marks.ts';
export { bringBackVersions, trashVersions } from './version-calls.ts';
export type { RemovedVersion } from './version-calls.ts';
export { framesDetail } from './act-detail.ts';
export { restoreOf, sendRestore } from './resubmit.ts';
export type { Restore } from './resubmit.ts';
export { bentText, submitNoteText, useRecordSubmit } from './submit-act.ts';
export type { SubmitPart } from './submit-act.ts';
