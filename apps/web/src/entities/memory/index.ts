// The memory entity: the SPA's view of what sits in memory: the status query, the rows, names, sizes and tips of the
// memory window, and the words of its pill and its offers.

export { MEMORY_POLL_MS, useMemoryStatus } from './queries.ts';
export { agedRow, barOf, clockOf, dimRow, fitRow, rowOf } from './memory-rows.ts';
export { iconOfRole } from './role-look.ts';
export { namesOf, shownName } from './row-names.ts';
export { unitsOf } from './row-merge.ts';
export { tipOf } from './memory-tip.ts';
export type { BlockBar, PartRow } from './memory-rows.ts';
export type { MemoryLight } from './memory-view.ts';
export { chipIcon, chipWord, PLACE_WORDS } from './row-place.ts';
export { fixedRefusalOfError, helperNoRoomReason, noRoomText } from './memory-fit.ts';
export type { ChipPlace, ChipSaying, MemoryButton, PlaceButton } from './row-place.ts';
export {
  failedWordOf,
  footOf,
  groupsOf,
  idleNoteOf,
  helperHintOf,
  helperOutOf,
  modelCaptionOf,
  modelDownloadPercent,
  modelHintOf,
  memoryLights,
  pillWord,
} from './memory-view.ts';
export { measuresOf } from './memory-geometry.ts';
export { useMemoryActions } from './use-memory-actions.ts';
export { autoModeWord } from './memory-acts.ts';
export { useLoadNeeded } from './use-load-needed.ts';
export { loadHelperAndRetry } from './load-helper.ts';
export { offerWaiting, settleOffers, showHolderToast, showNoFitToast } from './offer-toast.ts';
export { useMemoryWindowStore } from './memory-window.ts';
export { useMemoryReadingStore } from './memory-reading.ts';
export { MB_PER_GB, memoryShare, wholeGbOf } from './memory-share.ts';
export { enginePanelOf } from './engine-panel.ts';
export { languagePanelOf } from './language-panel.ts';
export { memoryCardOf } from './memory-card.ts';
export { default as CMemoryCard } from './c-memory-card/index.vue';
export type { EnginePanel } from './engine-panel.ts';
