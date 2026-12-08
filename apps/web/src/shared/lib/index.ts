// The SPA's shared helpers: the small pure functions, composables and word tables that more than one layer uses.

export { canCopyImage, canCopyText, copyImage, copyText } from './clipboard.ts';
export {
  IMAGE_ACCEPT,
  imageFilesOf,
  importRefusalReason,
  missText,
  pastedFile,
  prefilter,
  refinedMiss,
} from './image-files.ts';
export type { ImportMiss, MissedFile } from './image-files.ts';
export {
  ADULT_WORDS,
  chosenOf,
  clearFilter,
  cutCount,
  facetRows,
  filterTags,
  isFiltering,
  makerWord,
  LICENSE_WORDS,
  MAKER_WORDS,
  MEMORY_WORDS,
  offeredFields,
  PROVIDER_WORDS,
  readFilters,
  resetFilters,
  setFilter,
  SIZE_WORDS,
  toggleValue,
  wordOf,
} from './catalog-query.ts';
export type { CatalogField, FacetRow, FilterTag } from './catalog-query.ts';
export {
  ANY_PROVIDER,
  pickProvider,
  providerChoice,
  providerCounts,
  PROVIDER_FACET_SCOPE,
  LOCAL_SOURCES,
} from './provider-choice.ts';
export type { ProviderCount } from './provider-choice.ts';
export {
  readSavedCatalog,
  useInstalledToggle,
  useSavedCatalog,
  writeSavedCatalog,
} from './saved-catalog.ts';
export type { SavedCatalog } from './saved-catalog.ts';
export { useCatalogToggles } from './catalog-toggles.ts';
export { GUARD_PATH, GUARD_ROUTE, guardLocation, guardTarget } from './guard-route.ts';
export { useDragBadge } from './drag-badge.ts';
export { readFrameDrag, useDragCount, useDragKind } from './frame-drag.ts';
export { carriedFrames, registerDropTarget, setDrag, startCarry } from './pointer-drag.ts';
export type { CarryEnd } from './pointer-drag.ts';
export { CARRY_SLOP, dragIsLive, trackPress } from './pointer-press.ts';
export type { Press, PressEnd } from './pointer-press.ts';
export { useDropHold } from './use-drop-hold.ts';
export { useDropTarget } from './use-drop-target.ts';
export { useAgentStrip } from './agent-strip.ts';
export { WIZARD_SEEN_KEY, lookState, pickLook, spokenLanguage, startLook } from './device-look.ts';
export type { LookState } from './device-look.ts';
export {
  appShellBridge,
  captureShellBridge,
  fileShellBridge,
  questionShellBridge,
  saveFailedSource,
  shellBridge,
  windowShellBridge,
  zoomShellBridge,
} from './shell-bridge.ts';
export type {
  AppShellBridge,
  QuestionShellBridge,
  ShellAnswer,
  ShellAutostart,
  ShellPushSource,
  ShellQuestion,
  ShellZoom,
  ShellZoomAction,
  WindowAction,
  WindowState,
} from './shell-bridge.ts';
export type { DragKind } from './frame-drag.ts';
export { assetFileUrl, frameFileUrl } from './frame-url.ts';
export { conflictLine } from './conflict-lines.ts';
export { invalidFolderLine, pathReasonLine } from './path-wording.ts';
export { useDownloadNotes } from './download-notes.ts';
export { useHubCard } from './hub-card.ts';
export { hubImageUrl, ownerPictureUrl } from './hub-image-url.ts';
export { useHubPictures } from './hub-pictures.ts';
export { readmeChunks } from './readme-chunks.ts';
export {
  compactCount,
  countParts,
  counted,
  detailGapLine,
  failureLine,
  fileKey,
  fold,
  hiddenFact,
  hubFetchFact,
  modelsFetchFact,
  KEY_URLS,
  listCount,
  KEY_WORDS,
  storedKeysLine,
  HUB_DOWNLOAD_REFUSALS,
  modelFileKey,
  narrowOf,
  releaseFact,
  withLicense,
} from './hub-words.ts';
export { licenseCells, licenseFact, licenseOf } from './license.ts';
export type { LicenseFact } from './license.ts';
export {
  errorCode,
  errorReason,
  errorStatus,
  isEngineMissingError,
  refusalData,
  refusalLine,
  refusalLineToast,
  sourceWords,
  refusalToast,
  engineFlagsFailure,
} from './refusals.ts';
export type { RefusalWords } from './refusals.ts';
export type { DetailFacts, HubFacts, ListTotal, ReleaseFact } from './hub-words.ts';
export {
  actsShown,
  formatFileSize,
  formatProgress,
  HUB_DOWNLOAD_ENDS,
  hubFileSlot,
  hubFileStateOf,
  INSTALLED_SLOT,
  NO_SLOT,
  refusedBy,
  repoDownloadWord,
  repoRunSlot,
} from './hub-slot.ts';
export type { SlotContext, SlotView, StarterProgress } from './hub-slot.ts';
export {
  bytesHere,
  drawnRow,
  filesHere,
  installedStatus,
  splitHere,
  statusRow,
} from './hub-installed.ts';
export type { StatusRowView } from './hub-installed.ts';
export { fileNeedHint, fitHint, fitWords } from './fit-words.ts';
export { fitCard, fitReading } from './fit-card.ts';
export type { FitCard, FitReading } from './fit-card.ts';
export { useSearchDraft } from './search-draft.ts';
export { searchRows } from './search-rows.ts';
export { useWideSearch, wideStatus } from './wide-search.ts';
export { useEndReached } from './use-end-reached.ts';
export { useDelayedCommit } from './use-delayed-commit.ts';
export { useCatalogFacets } from './use-catalog-facets.ts';
export {
  catalogCuts,
  hubEmptyKind,
  mapPagedRows,
  offersShowAll,
  usePagedList,
  useHubPages,
} from './hub-pages.ts';
export type { EmptyKind, HubListState, ListCut } from './hub-pages.ts';
export { useStaleRefusal } from './stale-refusal.ts';
export { belongsTo, isFreeEscape } from './section-escape.ts';
export { takeInnerEscape, useInnerEscape } from './inner-escape.ts';
export { SETTINGS_LAYER, useSettingsLayer } from './settings-layer.ts';
export { jobPreviewUrl } from './job-preview-url.ts';
export { engineActFor, useEngineAct } from './engine-act.ts';
export type { EngineAct } from './engine-act.ts';
export { useEngineStepAsk } from './engine-step-ask.ts';
export { useLivePicture } from './use-live-picture.ts';
export type { ExportFormat, PreviewWidth } from './frame-url.ts';
export {
  clockText,
  dayClockText,
  approxSize,
  etaText,
  fileCount,
  formatDecimal,
  formatMinutes,
  MINUTES_UNIT,
  formatDuration,
  formatKb,
  formatWholeGb,
  GB_UNIT,
  formatPercent,
  formatGb,
  freeRoomLabel,
  formatMb,
  formatRate,
  formatSeconds,
  groupDigits,
} from './format.ts';
export { saveTextFile, startDownload } from './save-file.ts';
export { PORT_WORDS, judgePort, portFieldListeners, portText, usePortField } from './port-field.ts';
export type { PortCheck } from './port-field.ts';
export { isLoopbackHost } from './host.ts';
export { pairOf, spread } from './fingers.ts';
export type { Pair, Point } from './fingers.ts';
export { isDoubleTap } from './double-tap.ts';
export type { Tap } from './double-tap.ts';
export {
  VERSION_MARK_WORDS,
  engineMissing,
  fileLabelsText,
  modelFilesMissingText,
  roleWord,
} from './engine-words.ts';
export type { VersionMark } from './engine-words.ts';
export { creditWords } from './credit-words.ts';
export { clamp } from './math.ts';
export { CROP_HANDLES, dragCrop, gripAt } from './crop-rect.ts';
export type { CropGrip, CropRect } from './crop-rect.ts';
export {
  CROP_ANCHORS,
  cropAsk,
  dragFrame,
  effectOf,
  isEnlarged,
  isMoved,
  isUntouched,
  marginsOf,
  movePicture,
  pastLimits,
  placedBox,
  scalePicture,
  startCrop,
  typeSize,
} from './crop-state.ts';
export type { CropAnchor, CropState } from './crop-state.ts';
export { isCut } from './is-cut.ts';
export { moveItem } from './reorder.ts';
export { COMPACT_QUERY, TABLET_QUERY, TOUCH_QUERY, matchesNow, useMediaQuery } from './media.ts';
export { PHONE_QUERY, isPhone } from './phone.ts';
export { doorOf } from './remote-door.ts';
export type { DoorState } from './remote-door.ts';
export { FLOATING_LAYERS, underModal, useModalLayer } from './modal-layer.ts';
export { framesWord, modelCount, modelNoun } from './plural.ts';
export { knobWord } from './knob-word.ts';
export * from './side.ts';
export { nameTaken } from './name-taken.ts';
export { comparablePath, parentFolder, samePath, shortPath, tidyPath } from './windows-path.ts';
export { pushSample, rateOf } from './rate-meter.ts';
export type { RateSample } from './rate-meter.ts';
export { useRowMenu } from './use-row-menu.ts';
export { profileWord } from './profile-words.ts';
export { MENU_EDGE, placeBelow, placeTooltip } from './placement.ts';
export {
  SHORTCUTS,
  firstKeys,
  isAltKey,
  joinKeys,
  NO_KEYS,
  keyTable,
  notePressed,
  platformKeys,
  profileKeys,
  setSingleLetterKeys,
  shortcutKeys,
  shortcutOf,
  shortcutPressed,
  shortcutsOfTab,
  splitKeys,
  zoomsIn,
} from './shortcuts.ts';
export {
  comparesVersion,
  drawsLine,
  extendsSelection,
  keepsCropRatio,
  savesComment,
  scalesByWheel,
  scrollsSideways,
  sizesBrush,
  stepsCoarsely,
  togglesSelection,
  zoomsByWheel,
} from './gesture-keys.ts';
export type { Keycaps, KeyPress } from './shortcuts.ts';
export { SHORTCUT_GROUPS, SHORTCUT_TABS } from './shortcut-tabs.ts';
export type { ShortcutHandler } from './shortcut-tabs.ts';
export { noteKeyUsed, useKeysUsed } from './used-keys.ts';
export { bytesOf, percentOfBytes } from './download-bytes.ts';
export { fractionPercent } from './percent.ts';
export { useAltHeld, useShiftHeld } from './shift-state.ts';
export { keepFocusOnPress } from './keep-focus.ts';
export {
  holdBookmarkKey,
  isEditable,
  keyIsForElse,
  keyIsInLayer,
  pastedPictures,
} from './key-target.ts';
export {
  ACT_BUTTONS,
  GROUP_STEPS,
  ActEnded,
  ActRefused,
  DEAD_REASONS,
  actStateOf,
  deadReasonOf,
  deadRowText,
  leadOf,
  newestDone,
  nextRedo,
} from './act-history.ts';
export type {
  ActDirection,
  ActEntry,
  ActFlip,
  ActLead,
  ActMark,
  ActOutcome,
} from './act-history.ts';
export { confirmOpen, useConfirmOpen } from './confirm-open.ts';
export { holdActs, recordAct, useActStore } from './act-store.ts';
export { notificationDot, notify, useNotificationStore } from './notification-store.ts';
export type { Notification } from './notification-store.ts';
export { useFinishedStore } from './finished-store.ts';
export type { FinishedRecord } from './finished-store.ts';
export { swapFlips } from './act-swap.ts';
export { liveId, replaceId } from './act-ids.ts';
export { inversePatch, samePatch } from './setting-inverse.ts';
export type { AbsentValue } from './setting-inverse.ts';
export {
  arrowOf,
  hasCommandKey,
  isEnd,
  isEnter,
  isEscape,
  isHome,
  isSpace,
  isTab,
} from './control-keys.ts';
export { listMoveOf, rowFocusTarget } from './control-keys.ts';
export type { Arrow, ControlKeyEvent, ListMove } from './control-keys.ts';
export {
  focusBack,
  focusIsReturned,
  focusIsVisible,
  focusZone,
  openedByPointer,
  restoreFocus,
  trapTab,
} from './focus.ts';
export { focusLeft } from './focus-left.ts';
export { oneAtATime } from './one-at-a-time.ts';
export { backdropPress } from './modal-box.ts';
export { useHubDownload } from './use-hub-download.ts';
export { useSettle } from './use-settle.ts';
export { useConfirmAsk } from './use-confirm-ask.ts';
export { isFinger, LONG_PRESS_MS, useLongPress } from './use-long-press.ts';
export type { PressPoint } from './use-long-press.ts';
export { useMenuAsk } from './use-menu-ask.ts';
export { sendThrough, useHubStatusRow } from './use-hub-status-row.ts';
export { newLlmTaskId } from './task-id.ts';
export {
  createOnartIntro,
  POSTCARD_HOLD,
  POSTCARD_MOVE,
  postcardFrame,
  usePlayClock,
  useSway,
} from './motion/index.ts';
export type { PostcardFrame, Sway } from './motion/index.ts';
export { decodeImage, softPicture } from './soft-picture.ts';
export { useSvgRefs } from './use-svg-refs.ts';
export type { SoftOptions } from './soft-picture.ts';
export { allSettledBounded } from './settled.ts';
export { chunks } from './chunks.ts';
export { useEdgeScroll } from './edge-scroll.ts';
export { anonymousWorkspaceName, presetName, projectName, workspaceName } from './seed-names.ts';
export { variantLabel } from './variant-label.ts';
