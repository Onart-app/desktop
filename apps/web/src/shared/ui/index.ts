// The studio's own components: one single-file
// component per folder, `c-<name>/index.vue`. Other layers import only from here.
export { default as CAddressCell } from './c-address-cell/index.vue';
export { default as CAgentStrip } from './c-agent-strip/index.vue';
export { default as CBook } from './c-book/index.vue';
export { default as CButton } from './c-button/index.vue';
export { default as CCatalogCard } from './c-catalog-card/index.vue';
export type { CatalogFact, CatalogStats, HeadMark } from './c-catalog-card/catalog-card-types.ts';
export { default as CCatalogHead } from './c-catalog-head/index.vue';
export { default as CCatalogPane } from './c-catalog-pane/index.vue';
export { SORT_ICONS, useCatalogHead } from './c-catalog-pane/catalog-pane.ts';
export { folderAction } from './c-catalog-pane/catalog-pane.ts';
export type {
  CatalogHeadAction,
  CatalogRowsView,
  SortOption,
} from './c-catalog-pane/catalog-pane.ts';
export { default as CCatalogRows } from './c-catalog-rows/index.vue';
export { crownMark, fitMark, pageRow, stillCard } from './c-catalog-rows/catalog-row.ts';
export type { CatalogRow } from './c-catalog-rows/catalog-row.ts';
export { default as CCellSelect } from './c-cell-select/index.vue';
export { default as CColorTile } from './c-color-tile/index.vue';
export { default as CChip } from './c-chip/index.vue';
export { default as CConfirm } from './c-confirm/index.vue';
export { default as CConnRow } from './c-conn-row/index.vue';
export type { ConnState } from './c-conn-row/conn-state.ts';
export { default as CRestoreDialog } from './c-restore-dialog/index.vue';
export { default as CDivider } from './c-divider/index.vue';
export { default as CDoc } from './c-doc/index.vue';
export { default as CDragBadge } from './c-drag-badge/index.vue';
export { default as CDragBadgeHost } from './c-drag-badge-host/index.vue';
export { default as CDropZone } from './c-drop-zone/index.vue';
export { default as CEmptyState } from './c-empty-state/index.vue';
export { default as CFacts } from './c-facts/index.vue';
export { default as CFolderCell } from './c-folder-cell/index.vue';
export { default as CField } from './c-field/index.vue';
export { default as CFilterPopover } from './c-filter-popover/index.vue';
export { default as CFilterTag } from './c-filter-tag/index.vue';
export { default as CFitCard } from './c-fit-card/index.vue';
export { default as CFitMark } from './c-fit-mark/index.vue';
export { default as CHoverCard } from './c-hover-card/index.vue';
export { default as CHubDetail } from './c-hub-detail/index.vue';
export { default as CHubEmpty } from './c-hub-empty/index.vue';
export { default as CHubWide } from './c-hub-wide/index.vue';
export { default as CHubFacts } from './c-hub-facts/index.vue';
export { default as CHubDownloads } from './c-hub-downloads/index.vue';
export { default as CHubFiles } from './c-hub-files/index.vue';
export type { HubFileRow } from './c-hub-files/index.vue';
export type { HubFileGroup } from './c-hub-downloads/index.vue';
export { default as CHubHead } from './c-hub-head/index.vue';
export { default as CHubInstalled } from './c-hub-installed/index.vue';
export { default as CHubList } from './c-hub-list/index.vue';
export { default as CHubSection } from './c-hub-section/index.vue';
export { default as CHubStatus } from './c-hub-status/index.vue';
export { default as CHubStrip } from './c-hub-strip/index.vue';
export { default as CHubThumb } from './c-hub-thumb/index.vue';
export { default as CProviderLogo } from './c-provider-logo/index.vue';
export { default as CEngineLogo } from './c-engine-logo/index.vue';
export { default as CEngineRow } from './c-engine-row/index.vue';
export { default as CTopBlock } from './c-top-block/index.vue';
export { default as CPathButtons } from './c-path-buttons/index.vue';
export { default as CHubMark } from './c-hub-files/c-hub-mark/index.vue';
export { default as CSourceChoice } from './c-source-choice/index.vue';
export type { AgentMark } from './c-provider-logo/brand-mark.ts';
export { default as CProviderStack } from './c-provider-stack/index.vue';
export { default as CIconButton } from './c-icon-button/index.vue';
export { default as CImageChecker } from './c-image-checker/index.vue';
export { default as CImagePicture } from './c-image-picture/index.vue';
export { default as CImageStage } from './c-image-stage/index.vue';
export { nudgeSplit, SPLIT_START } from './c-image-stage/compare.ts';
export type { CompareMode } from './c-image-stage/compare.ts';
export { default as CImageViewer } from './c-image-viewer/index.vue';
export { useTouchStage } from './c-image-stage/use-touch-stage.ts';
export { clearOfCorner, useZoom } from './c-image-stage/use-zoom.ts';
export { fitScale } from './c-image-stage/zoom.ts';
export type { Size } from './c-image-stage/zoom.ts';
export {
  isStrayRepeat,
  SPACE_TAP_MS,
  spaceRelease,
  stageKeyOf,
} from './c-image-stage/stage-keys.ts';
export type { StageKey, StageKeyContext } from './c-image-stage/stage-keys.ts';
export { pressListener, toolRoute } from './c-image-stage/tool-route.ts';
export type { ToolPhase } from './c-image-stage/tool-route.ts';
export { default as CKbd } from './c-kbd/index.vue';
export { default as CMaskLayer } from './c-mask-layer/index.vue';
export { BRUSH_MAX, BRUSH_MIN, defaultBrush } from './c-mask-layer/mask-ops.ts';
export { byKind } from './c-mask-layer/mask-ops.ts';
export type { MaskKind, MaskTool } from './c-mask-layer/mask-ops.ts';
export type { MaskStep } from './c-mask-layer/mask-model.ts';
export type { MaskSurfaces } from './c-mask-layer/mask-surface.ts';
export { fakeSurfaces } from './c-mask-layer/fake-surface.ts';
export { default as CMenu } from './c-menu/index.vue';
export { default as CRowMenu } from './c-row-menu/index.vue';
export { default as CModalBox } from './c-modal-box/index.vue';
export { default as CMoreMenu } from './c-more-menu/index.vue';
export { useMoreButton } from './c-more-menu/use-more-button.ts';
export { SERVER_ROW, serverName, serverRow } from './c-menu/server-row.ts';
export { default as CServerPage } from './c-server-page/index.vue';
export { default as CNameField } from './c-name-field/index.vue';
export { default as CNavRow } from './c-nav-row/index.vue';
export { default as CNoteLine } from './c-note-line/index.vue';
export { default as COnartMark } from './c-onart-mark/index.vue';
export { default as CPage } from './c-page/index.vue';
export { default as CPageGroup } from './c-page/c-page-group/index.vue';
export { default as CPageRow } from './c-page/c-page-row/index.vue';
export type { PageHeadSpec, PageSpec } from './c-page/page-spec.ts';
export { default as CPopover } from './c-popover/index.vue';
export { default as CQr } from './c-qr/index.vue';
export { default as CQrButton } from './c-qr-button/index.vue';
export { default as CProgress } from './c-progress/index.vue';
export { default as CRefCircles } from './c-ref-circles/index.vue';
export { default as CRemoveBadge } from './c-remove-badge/index.vue';
export { default as CRecommendedSlider } from './c-recommended-slider/index.vue';
export { default as CSearchField } from './c-search-field/index.vue';
export { default as CSectionHeader } from './c-section-header/index.vue';
export { default as CSegmented } from './c-segmented/index.vue';
export { default as CSecretField } from './c-secret-field/index.vue';
export { default as CSegments } from './c-segments/index.vue';
export { default as CSettingRow } from './c-setting-row/index.vue';
export { default as CSharedMark } from './c-shared-mark/index.vue';
export { default as CSettingsGate } from './c-settings-gate/index.vue';
export { default as CShareBar } from './c-share-bar/index.vue';
export type { SharePart } from './c-share-bar/index.vue';
export { default as CShareRing } from './c-share-ring/index.vue';
export { default as CSlider } from './c-slider/index.vue';
export { default as CStepper } from './c-stepper/index.vue';
export { default as CSwitch } from './c-switch/index.vue';
export { default as CSwitchRow } from './c-switch-row/index.vue';
export { default as CToast } from './c-toast/index.vue';
export { default as CToastHost } from './c-toast-host/index.vue';
export { default as CTooltip } from './c-tooltip/index.vue';
export {
  resetTooltipState,
  TOOLTIP_DELAY_MS,
  tooltipDelay,
  TOUCH_HINT_MS,
} from './c-tooltip/hover-state.ts';
export {
  clearToasts,
  ACT_SLOT,
  DISCARD_GRACE_MS,
  dismissToast,
  goToAct,
  setToastAnchor,
  toastAnchor,
  setToastSurface,
  toastAct,
  TOAST_TTL_MS,
  UNTIL_SETTLED_MS,
  showToast,
  toasts,
} from './c-toast-host/toasts.ts';
export { useToastSurface } from './c-toast-host/use-toast-surface.ts';
export { pressAct } from './c-toast-host/act-press.ts';
export { copyWithToast } from './c-toast-host/copy-toast.ts';
export { askOrder } from './c-toast-host/order-toast.ts';
export { toastEngineMissing } from './c-toast-host/engine-missing-toast.ts';
export type { Tally, ToastAction } from './c-toast-host/toasts.ts';
export { default as CIcon } from './icons/c-icon/index.vue';
export {
  ICON_NAMES,
  iconEntry,
  isMaterialIcon,
  pressedIcon,
  ratioIconName,
} from './icons/registry.ts';
export { floatingLayerOpen } from './floating-layer.ts';
export type { IconName, RatioIconName, RegisteredIconName } from './icons/registry.ts';
export { tidyEntries, typeAhead, typedWord } from './c-menu/menu-model.ts';
export type {
  MenuEntry,
  MenuItem,
  MenuPick,
  MenuPlace,
  MenuShifted,
  MenuTrail,
} from './c-menu/menu-model.ts';
export { circleTakesKey } from './c-ref-circles/ref-circles.ts';
export type { RefCircleItem } from './c-ref-circles/ref-circles.ts';
export type { DropTarget } from './c-ref-circles/ref-reorder.ts';
