// The frame-actions feature: what the user can do to frames in the gallery: the right-click menu's rows and keys, and the
// move, purge, restore, refine and comment actions behind them. The acts draw nothing of their own.

export {
  compareLabel,
  MOVE_WORDS,
  canUpscaleFrame,
  favoriteLabel,
  canSheet,
  fitsCount,
  frameActionForKey,
  frameActionWords,
  frameMenuEntries,
  imageRowName,
  isOrderAction,
  requestlessAction,
  trashMenuEntries,
  trashViewAction,
  viewAction,
} from './frame-menu.ts';
export { catalogKindOf, refusedItem } from './act-refusal.ts';
export type { ActRefusal, ActRefusals } from './act-refusal.ts';
export { isFrameAction } from './frame-action-id.ts';
export { HOLD_WORDS, isHeld } from './frame-hold.ts';
export type { FrameHold } from './frame-hold.ts';
export { useFrameHold, useFrameHolds } from './use-frame-hold.ts';
export { FRAME_ACTION_IDS } from './frame-action-id.ts';
export type { FrameActionId } from './frame-action-id.ts';
export { procedureRefusalWords, unreachableIds } from './frame-refusal.ts';
export { useForgetOffer } from './use-forget.ts';
export { useSelectionActions } from './use-selection-actions.ts';
export type { SelectionActions } from './use-selection-actions.ts';
export { useOrderFrames } from './use-order.ts';
export type { OrderStep } from './use-order.ts';
export { DETAIL_WORDS, useDetailBlock, useDetailSupport } from './use-detail-support.ts';
export { useAreaSupport, useGrowModel, useInpaintSupport } from './use-inpaint-support.ts';
export type { GrowModel } from './use-inpaint-support.ts';
export { useCropFrame } from './use-crop.ts';
export type { CropCall } from './use-crop.ts';
export { useRefine } from './use-refine.ts';
export { useRunProcedure } from './use-procedure.ts';
export { useFrameComment } from './use-comment.ts';
export { usePurgeAllowed, usePurgeConfirm, usePurgeFrames, useShiftForGood } from './use-purge.ts';
export { default as CPlaceDialog } from './c-place-dialog/index.vue';
export { default as CMovePick } from './c-move-pick/index.vue';
export { default as CCollectMenu } from './c-collect-menu/index.vue';
export { default as CUpscaleMenu } from './c-upscale-menu/index.vue';
export { default as COtherModelMenu } from './c-other-model-menu/index.vue';
export { useOriginalOf } from './use-original.ts';
export { default as CSheetViewer } from './c-sheet-viewer/index.vue';
export { useMenuAsk } from './use-menu-ask.ts';
export type { MenuAsk } from './use-menu-ask.ts';
export { useCollectionView } from './use-collection-view.ts';
export { useMoveFrames } from './use-move.ts';
export { useOpenInProject } from './use-open-in-project.ts';
export { useFootDrops } from './use-foot-drops.ts';
export { useRestoreFrames } from './api-actions.ts';
export { usePlaceDialog } from './use-place-dialog.ts';
export { useMovePick } from './use-move-pick.ts';
export { useDetachVersion, useRemoveVersion } from './use-version.ts';
export { useDuplicateFrames } from './use-duplicate.ts';
export { useVersionsWith } from './use-versions-with.ts';
