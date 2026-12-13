<script setup lang="ts">
import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import {
  cachedFrame,
  canHoldTransparency,
  frameFileName,
  frameNames,
  hasParams,
  liveVersions,
  useCardVersions,
  useFrameStore,
  VERSION_WORDS,
  whiteFactOf,
} from '../../entities/frame/index.ts';
import {
  projectLine,
  useFromElsewhere,
  useProjects,
  useScopeAnonymous,
} from '../../entities/project/index.ts';
import {
  refsRefusalWords,
  useOtherModelChoices,
  requestSourceFrameOf,
  useDraftStore,
  useIntakeDoors,
} from '../../features/compose/index.ts';
import {
  usePurgeAllowed,
  CMovePick,
  CPlaceDialog,
  canUpscaleFrame,
  catalogKindOf,
  CCollectMenu,
  COtherModelMenu,
  CUpscaleMenu,
  useShiftForGood,
  useSelectionActions,
  useFrameHold,
  useFrameHolds,
  frameActionWords,
  useAreaSupport,
  useInpaintSupport,
  useOriginalOf,
} from '../../features/frame-actions/index.ts';
import { useOpenHelperCatalog } from '../../features/settings-nav/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  canCopyImage,
  canCopyText,
  frameFileUrl,
  isLoopbackHost,
  NO_KEYS,
  PHONE_QUERY,
  scalesByWheel,
  useMediaQuery,
} from '../../shared/lib/index.ts';
import { CConfirm, CIconButton, CImageStage, CMenu } from '../../shared/ui/index.ts';
import CPreviewAreaButton from './c-preview-area-button/index.vue';
import CPreviewCropButton from './c-preview-crop-button/index.vue';
import CPreviewAreaFoot from './c-preview-area-foot/index.vue';
import CPreviewAreaTitle from './c-preview-area-title/index.vue';
import CPreviewAreaTools from './c-preview-area-tools/index.vue';
import CPreviewCompare from './c-preview-compare/index.vue';
import CPreviewCropBar from './c-preview-crop-bar/index.vue';
import CPreviewLayers from './c-preview-layers/index.vue';
import CPreviewCompareSheet from './c-preview-compare-sheet/index.vue';
import CPreviewHistory from './c-preview-history/index.vue';
import CPreviewMaking from './c-preview-making/index.vue';
import CPreviewPhone from './c-preview-phone/index.vue';
import CPreviewSide from './c-preview-side/index.vue';
import CPreviewStageVotes from './c-preview-stage-votes/index.vue';
import { paramsJson } from './frame-info.ts';
import { neighbourVersion } from './preview-history.ts';
import { makingRefusals } from './preview-making.ts';
import { previewMenuEntries } from './preview-menu.ts';
import { refPlaceEntries, refPlaces } from './preview-actions.ts';
import { useAreaMode } from './use-area-mode.ts';
import { usePreviewCrop } from './use-preview-crop.ts';

import { useCardFollow } from './use-card-follow.ts';
import { useCommentAsk } from './use-comment-ask.ts';
import { useComparison } from './use-comparison.ts';
import { useFrameActions } from './use-frame-actions.ts';
import { useFrameDo } from './use-frame-do.ts';
import { useFrameMenu } from './use-frame-menu.ts';
import { useFullArea } from './use-full-area.ts';
import { useHandOff } from './use-hand-off.ts';
import { useLeaveActs } from './use-leave-acts.ts';
import { useMakingStage } from './use-making-stage.ts';
import { useNeighbours } from './use-neighbours.ts';
import { usePreviewFocus } from './use-preview-focus.ts';
import { usePreviewKeys } from './use-preview-keys.ts';
import { usePreviewWheel } from './use-preview-wheel.ts';
import { useToastAnchor } from './use-toast-anchor.ts';
import { useRefDoor } from './use-ref-door.ts';
import { useRefViewer } from './use-ref-viewer.ts';

import type { CardId, FrameId, ModelId, Vote } from '@onart/contracts';
import type { OpenTarget } from '../../entities/frame/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { DetailListeners } from './c-preview-detail/index.vue';
import type { MaskKind, MaskSurfaces, MenuPick, ToolPhase } from '../../shared/ui/index.ts';
import type { CompareSide } from './use-compare-sides.ts';
import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { Frame } from '@onart/contracts';

/** «Видалити назавжди»: the frame menu's own words for it. */
const purgeLabel = (): string => frameActionWords('purge').label;

/**
 * The viewer: one frame large, with everything the studio knows about it and the actions on it. The page above owns which frame is
 * open (`frameId`, null is closed) and hears `open` (this frame wants to be shown: a neighbour, a double-click or Space on the gallery's
 * hovered or selected frame, or a frame the job cache already had) and `close`. The gallery's frame store gives the order (the
 * neighbours are fetched ahead) and takes the intents the parameters panel answers. The desktop stage is `c-image-stage` (zoom, pan,
 * the footer); «На всю область» hides the side panel and is remembered in this browser, never the phone's. The wheel never reaches the
 * gallery behind. The side panel (`c-preview-side`) is the info; a right click on the image opens the frame menu of the gallery; the
 * keys are `preview-keys.ts`, heard on the window before the page behind sees them. A frame in the trash gets the trash view's subset
 * everywhere (restore, delete for good on the PC alone, no votes, no comment). On the phone the dialog is `c-preview-phone`: the
 * picture full bleed with swipes, a bar of the frequent actions and the info in a bottom sheet whose state is the route's (`info`).
 * The desktop stage also holds the viewer's one floating bar (`bar` slot, bottom centre): the card's versions, or in the area mode the tools; the
 * stage keeps its room under the picture whether or not a bar is drawn. «Правити ділянку» floats at the stage's top-right (`corner`). «На всю область»
 * shows the picture alone. `againstId` turns the viewer into the comparison of two frames (`frameId` is A, the frame earlier in the gallery's order; the route
 * holds both): the stage draws both, ← / → move the border instead of stepping through the gallery, and the side panel (the phone's
 * info sheet) is `c-preview-compare`.
 *
 * The script only wires: what each part does lives in its `use-*.ts` (full area, neighbours, the card's history, comment, hand-offs to
 * the parameters panel, references, the acts that leave the frame, the menu, the action table, keys, wheel, focus).
 */
const props = withDefaults(
  defineProps<{
    frameId: FrameId | null;
    /**
     * A card of a request of several seeds whose first frame has not landed, shown while `frameId` is null (`c-preview-making`): the live
     * preview and the request's row; null: no such card is open.
     */
    cardId?: CardId | null;
    /** The second frame of a comparison (B); null: the plain viewer. */
    againstId?: FrameId | null;
    /** The phone's info sheet is open (the route's `info`). */
    info?: boolean;
    /** Whether the gallery's vote filter takes a frame off the screen once it carries this vote (null: cleared): such a vote then says so and offers «Скасувати». */
    hidesVote?: (vote: Vote | null) => boolean;
    /** The surfaces the area mode's mask layer draws on: the canvas ones by default (a test gives fakes, since happy-dom has no canvas). */
    surfaces?: MaskSurfaces | undefined;
  }>(),
  { cardId: null, againstId: null, info: false, hidesVote: () => false, surfaces: undefined },
);
const emit = defineEmits<{
  /** This frame wants to be shown; with `against` as the comparison of the two. */
  open: [id: FrameId, against?: FrameId | undefined];
  close: [];
  /** The phone's info sheet asks to open or close. */
  info: [open: boolean];
}>();

const frames = useFrameStore();

const { orpc, client } = useStudioApi();
const queryClient = useQueryClient();

const frameQuery = useQuery(
  orpc.frames.get.queryOptions({
    input: computed(() => (props.frameId === null ? skipToken : { id: props.frameId })),
    // the gallery's list already holds the frame: its vote and the sheet are right on the first paint
    placeholderData: () =>
      props.frameId === null ? undefined : cachedFrame(queryClient, orpc, props.frameId),
  }),
);
const frame = computed<Frame | undefined>(() =>
  frameQuery.data.value?.id === props.frameId ? frameQuery.data.value : undefined,
);

// the open card's history: the viewer follows the card's main, the keys and the base circle act on it, and an open version that is
// not main reads the card's marks
const card = useCardVersions(frame);
const marked = card.marked;
/** How many live versions the open card has (the phone's strip switch shows it). */
const versionCount = computed(() => liveVersions(card.items.value).length);

// an imported picture is refined with the parameters panel's model, so its button follows that model
const draft = useDraftStore();
const actions = useFrameActions(
  frame,
  {
    existing: (id) => {
      emit('open', id);
    },
  },
  () => draft.modelId,
  () => draft.prompt,
);

// an imported picture and a frame a procedure made have no prompt, seed or model (a frame still loading is assumed to have them)
const hasRequest = computed(() => frame.value === undefined || hasParams(frame.value));
/** The frame is below 2048 px on its long side (or not known yet): «Збільшити до 2048» can work on it, as the row and the menu read it. */
const canUpscale = computed(() => frame.value === undefined || canUpscaleFrame(frame.value));
// the gallery's actions on frames (edit, more variants, the trash), run on the open frame
// a comparison's second frame carries its own marks: its undo and its star read them, never the open frame's
const marksOf = (id: FrameId) =>
  id === props.againstId ? cachedFrame(queryClient, orpc, id) : marked.value;
const gallery = useSelectionActions({
  voteOf: (id) => marksOf(id)?.vote,
  hidesVote: (vote) => props.hidesVote(vote),
  favoriteOf: (id) => marksOf(id)?.favorite === true,
  hasRequest: () => hasRequest.value,
  sizeOf: () => frame.value,
  whiteOf: () => whiteFactOf(frame.value ?? {}),
  modelOf: () =>
    frame.value !== undefined && hasParams(frame.value) ? frame.value.model : undefined,
});
const openCatalog = useOpenHelperCatalog();
// the second frame of a comparison: B's record, the mode, the border, the swap and B's votes
// what holds a frame now, asked of the sides of a comparison one by one
const holds = useFrameHolds();
const {
  comparing,
  againstFrame,
  namesB,
  titleB,
  stageAgainst,
  mode: compareMode,
  split,
  nudgeBorder,
  swapFrames,
  compareVersions,
  returnTo,
  actOnSide,
  openSide,
  sideMenuEntries,
  openSideMenu,
  pickFromSideMenu,
} = useComparison({
  frameId: () => props.frameId,
  againstId: () => props.againstId,
  open: (id, against) => {
    emit('open', id, against);
  },
  alone: show,
  marks: () => ({ vote: marked.value?.vote, favorite: marked.value?.favorite === true }),
  run: (action, ids) => gallery.run(action, ids),
  holdOf: (id) => holds([id]),
});
// the stage's version in the making: a seed of the card's request (or an edit) shown live over the card's landed frame; a comparison shows none
const making = useMakingStage({
  frameId: () => props.frameId,
  card,
  open: show,
});
/** The stage shows a version that is still being drawn: its frame acts rest, and the area tools do not open. */
const onMaking = computed(() => !comparing.value && making.stage.value !== null);
// the acts that apply to the open frame but cannot act now (no model of their kind, nothing to whiten, a version still being drawn): their rows say why, their keys stay silent
const refusals = computed(() =>
  props.frameId === null
    ? {}
    : { ...gallery.refusalsOf([props.frameId]), ...(onMaking.value ? makingRefusals() : {}) },
);
// the page may have no clipboard to put a picture on
const canRefine = actions.canRefine;
// «Правити ділянку» runs on the panel's model: it works where that model has a mode for it, a mask mode or a mode that takes layout boxes
const canInpaint = useInpaintSupport(() => draft.modelId);
// what the editor offers on it: the brush and its kinds where it repaints an area, the «Рамки» tool where a mode takes boxes
const areaSupport = useAreaSupport(() => draft.modelId);
// what the panel would refuse of this frame: a model or a stack that takes no more references, a busy assistant
const doors = useIntakeDoors(() => (frame.value === undefined ? [] : [frame.value.id]));
const refReason = computed(() =>
  doors.refs.value === null ? null : refsRefusalWords(doors.refs.value),
);
const copyable = canCopyImage();
const copyableText = canCopyText();
// what holds the open frame now (a job reads it, the gallery moves): the acts it blocks are refused in the row and left out of the menu
const held = useFrameHold(() => (frame.value === undefined ? [] : [frame.value.id]));
/** What holds each side of a comparison: A is the open frame, B the second one. */
const sideHolds = computed(() => ({
  a: held.value,
  b: props.againstId === null ? null : holds([props.againstId]),
}));

// a frame in the trash: the trash view's actions, and the one question before it is deleted for good (the PC alone)
const trashed = computed(() => frame.value?.status === 'trashed');
const canPurge = usePurgeAllowed();
const shiftForGood = useShiftForGood();
// «Показати в теці» opens Explorer on the PC: another device is not offered it (the device, never the window's width)
const canReveal = isLoopbackHost(window.location.hostname);
// a session has no Explorer to show a frame in, no vote, no «Обране» and no trash
const anonymous = useScopeAnonymous();

// the phone's viewer: the menu is a sheet, the bar gets the actions a keyboard would do
const phone = useMediaQuery(PHONE_QUERY);
const box = ref<HTMLElement | null>(null);
const stage = ref<InstanceType<typeof CImageStage> | null>(null);
const phoneView = ref<InstanceType<typeof CPreviewPhone> | null>(null);

const { full, fullArea, setFull, lend } = useFullArea({ phone, box, stage });

const { previous, next, previousShown, nextShown, counter, heir } = useNeighbours({
  frameId: () => props.frameId,
  frame: () => frame.value,
  mainId: () => card.main.value?.id,
  phone,
});

/** The open frame's pixel size: the stage draws nothing until it is known. */
const frameSize = computed(() =>
  frame.value === undefined ? undefined : { width: frame.value.width, height: frame.value.height },
);
/** The size the stage draws at: the version in the making's own, else the open frame's. */
const stageSize = computed(() =>
  onMaking.value ? (making.stage.value?.size ?? frameSize.value) : frameSize.value,
);
/** The live picture the stage draws while it shows a version in the making; null before the engine has offered a preview. */
const makingPicture = computed(() =>
  onMaking.value ? (making.stage.value?.picture ?? null) : null,
);
/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;
const title = computed(() => (frame.value === undefined ? t().frame : frameFileName(frame.value)));
const names = computed(() => frameNames(actions.modelInfo.value, frame.value));

function copy(what: string, value: string): void {
  void actions.copy(what, value);
}

/** Leaves the viewer, or a comparison the history opened (back to the version that was on screen). */
function close(): void {
  if (returnTo.value === null) {
    emit('close');
  } else {
    emit('open', returnTo.value);
  }
}

/** Esc and the like: the phone's open info sheet first, else «Назад» (a reference's frame returns to the frame it was picked on). */
function dismiss(): void {
  if (phone.value && props.info) {
    emit('info', false);
  } else {
    back();
  }
}

/** Shows `id` (a neighbour) when there is one. */
function show(id: FrameId | undefined): void {
  if (id !== undefined) {
    emit('open', id);
  }
}

/** A swipe committed on the phone, or a chevron of the stage: the neighbour on that side, when there is one; its card opens on its newest version. */
function onStep(direction: 'previous' | 'next'): void {
  const id = direction === 'next' ? next.value : previous.value;
  if (id !== undefined) {
    making.openCard(id, false);
  }
}

/** Asks for `target`: a card's frame (it opens on the card's newest version), a frame of its own, or the comparison of two. */
function openFrame({ id, against, card: asCard }: OpenTarget): void {
  if (against === undefined && asCard === true) {
    making.openCard(id);
  } else if (against === undefined) {
    emit('open', id);
  } else {
    emit('open', id, against);
  }
}

const comment = useCommentAsk({
  frame,
  comment: () => marked.value?.comment,
  phone,
  info: () => props.info,
  box,
  fullArea,
  leaveFull: () => {
    setFull(false);
  },
  openInfo: () => {
    emit('info', true);
  },
});

const handOff = useHandOff({
  frameId: () => props.frameId,
  againstId: () => props.againstId,
  close,
  run: gallery.run,
});

// why the area mode is refused for a kind of area: a frame in the trash; for the edit kind a panel model with no mode for it; for the detail
// kind (the same reason the menu's «Ділянки…» gives) a frame whose model takes no start image
function areaRefusalOf(paints: MaskKind): string | null {
  if (trashed.value) {
    return VERSION_WORDS.trashed;
  }
  if (onMaking.value) {
    return t().refusal.stillMaking;
  }
  if (paints === 'detail') {
    return refusals.value['detail-areas']?.line ?? null;
  }
  return canInpaint.value ? null : w().common.noAreaMode;
}
/** Why «Правити ділянку» is refused. */
const areaRefusal = computed(() => areaRefusalOf('edit'));

// the area mode («Правити ділянку»): the user paints the area to change; «Готово» hands the frame with its mask to the panel
const maskLayer = ref<AreaLayer | null>(null);
const area = useAreaMode({
  layer: maskLayer,
  frameId: () => props.frameId,
  frame: () => frame.value,
  comparing: () => comparing.value,
  refusal: areaRefusalOf,
  open: show,
  view: lend,
  handOff: (id, mask, boxes) => {
    handOff.masked(id, mask, boxes, title.value);
  },
  paints: () => areaSupport.paints.value,
  boxLimit: () => areaSupport.boxes.value,
  // the boxes the panel holds stand with its base: they start the visit where the open frame is that base
  held: () => (draft.base && draft.refs[0]?.id === props.frameId ? draft.boxes : []),
});
/** Why «Кадрувати…» is refused: a frame in the trash. */
const cropRefusal = computed(() => {
  if (trashed.value) {
    return VERSION_WORDS.trashed;
  }
  return onMaking.value ? t().refusal.stillMaking : null;
});
/** The overlay button: it enters the tool, and while the tool is on leaves it (the cancel, as Esc does). */
function toggleCrop(): void {
  if (crop.on.value) {
    crop.leave();
  } else {
    crop.enter();
  }
}
/** The overlay button: it enters the mode, and while the mode is on leaves it (the cancel, as Esc does). */
function toggleArea(): void {
  if (area.on.value) {
    area.leave();
  } else {
    enterArea();
  }
}

// the crop tool («Кадрувати…»): the user drags the frame's edges over the picture, moves and scales it, or types sizes; «Застосувати» makes a
// new frame beside the old. It and the area mode share the stage's tool, the floating bar and the keys, so one is on at a time
const layers = ref<InstanceType<typeof CPreviewLayers> | null>(null);
const crop = usePreviewCrop({
  frameId: () => props.frameId,
  frame: () => frame.value,
  comparing: () => comparing.value,
  refusal: () => cropRefusal.value,
  open: show,
  area,
  setFull,
  panelModel: () => draft.modelId,
});
/** The area mode or the crop mode is on: the stage's tool is theirs, the bar holds their controls and the frame's keys rest. */
const tooling = computed(() => area.on.value || crop.on.value);
/** Why the footer's view switch stands still: the mode that is on says so. */
const whileTooling = computed(() => {
  if (area.on.value) {
    return w().common.whileArea;
  }
  return crop.on.value ? w().common.whileCrop : undefined;
});
/** Enters the area mode; the crop mode, if on, ends first. */
function enterArea(): void {
  crop.leave();
  area.enter();
}
/** «Деталізувати» › «Ділянки…»: the area mode with the brush on the detail kind. */
function enterDetailAreas(): void {
  crop.leave();
  area.enter('detail');
}
/** The stage's `tool` event goes to the layer of the mode that is on. */
function routeTool(phase: ToolPhase, event: PointerEvent): void {
  if (crop.on.value) {
    layers.value?.cropPointer(phase, event);
  } else if (area.boxing.value) {
    layers.value?.boxesPointer(phase, event);
  } else {
    area.route(phase, event);
  }
}

// a main that changes while the user paints (an edit of this card finished) is not followed: that would drop the strokes
const { stepVersion, openLinked } = useCardFollow({
  card,
  frameId: () => props.frameId,
  still: () => comparing.value || trashed.value || tooling.value,
  open: show,
});

/** The history's ask: a version to show (a base or a version to make main), or, with `against`, the comparison of the shown version with it. */
function openFromHistory(id: FrameId, against?: FrameId): void {
  if (against === undefined) {
    openLinked(id);
  } else {
    compareVersions(id, against);
  }
}

const {
  showRefs,
  leave: back,
  returns: backReturns,
} = useRefViewer({
  frameId: () => props.frameId,
  open: show,
  close,
});
/** What the viewer's leave control does: ← «Назад» along the references' trail, else ✗ «Закрити». */
const leaveAs = computed(() => (backReturns.value ? 'back' : 'close'));
const refDoor = useRefDoor(() => frame.value, showRefs);

const leave = useLeaveActs({
  frameId: () => props.frameId,
  frame: () => frame.value,
  trashed: () => trashed.value,
  get canPurge() {
    return canPurge.value;
  },
  gallery,
  neighbour: () => heir.value,
  open: show,
  close,
});
const { placeDialog, movePick, confirmPurge } = leave;
const { open: purgeOpen, title: purgeTitle } = confirmPurge;

const menu = useFrameMenu({ frameId: () => frame.value?.id });
const {
  open: menuOpen,
  point: menuPoint,
  byTouch: menuByTouch,
  collect,
  upscale,
  otherModel,
} = menu;
// the second menu of «Збільшити…» reads the size of the frame it opened on
const upscaleSizes = computed(() => [frame.value]);
// «Той самий кадр на іншій моделі»: the models its menu offers for the open frame; a pick asks the frame on that model
const otherModelChoices = useOtherModelChoices(() => otherModel.asked.value?.ids[0]);
function onOtherModelPick(model: ModelId): void {
  const id = otherModel.asked.value?.ids[0];
  if (id !== undefined) {
    gallery.onModel(id, model);
  }
}
// «Порівняти з оригіналом»: the frame it repeats on another model, while that frame is still there
const original = useOriginalOf(() => (frame.value === undefined ? [] : [frame.value.id]));

// the generated frame the open frame's parameters come from, resolved when the frame opens so that «Копіювати параметри»
// writes to the clipboard inside the click (Safari, the phone, refuses a write after a round trip); null while unknown
const sourceQuery = useQuery({
  queryKey: computed(() => ['params-source', frame.value?.id ?? null]),
  queryFn: async () => {
    const open = frame.value;
    return open === undefined ? null : ((await requestSourceFrameOf(client, open)) ?? null);
  },
  enabled: computed(() => frame.value !== undefined && hasParams(frame.value)),
});

/**
 * «Копіювати параметри»: the open frame's name and every parameter, as labelled JSON (a generated frame only; an imported one has
 * none). A frame a procedure made gives the parameters of the generated frame it comes from, read in advance
 * (`sourceQuery`) so the copy stays inside the click; a chain that broke stands on the frame's own record.
 */
function copyParams(): void {
  const open = frame.value;
  if (open === undefined || !hasParams(open)) {
    return;
  }
  // while the source is still being read the frame's own record answers: a procedure frame copies its original's fields
  copy(t().block.paramsCopy, paramsJson(open, sourceQuery.data.value ?? open));
}

function retry(): void {
  void frameQuery.refetch();
}

// opened from «Обране» or a collection, the viewer names the frame's project (the head) and offers «Відкрити в колекції»; a trashed
// frame has neither
const fromElsewhere = useFromElsewhere();
const projects = useProjects();
const elsewhere = computed(() => fromElsewhere.value && !trashed.value);
const projectWords = computed(() =>
  elsewhere.value && frame.value !== undefined
    ? projectLine(projects.data.value, frame.value.projectId)
    : undefined,
);

/** What each action of the frame menu does, by the menu's own ids (the keys share them). */
const { DO, runKey, onMenuAction } = useFrameDo({
  frameId: () => props.frameId,
  frame: () => frame.value,
  trashed: () => trashed.value,
  shiftForGood,
  gallery,
  can: {
    request: () => hasRequest.value,
    get purge() {
      return canPurge.value;
    },
    upscale: () => canUpscale.value,
    refused: (action) => refusals.value[action] !== undefined,
    inpaint: () => canInpaint.value,
    reveal: canReveal,
  },
  copy,
  process: actions.process,
  by: {
    collect: menu.collectOpen,
    'upscale-to': menu.upscaleOpen,
    'other-model': menu.otherModelOpen,
    uncollect: menu.collectOut,
    ref: handOff.ref,
    prompt: handOff.prompt,
    params: handOff.params,
    variants: handOff.variants,
    describe: handOff.describe,
    edit: handOff.edit,
    inpaint: enterArea,
    'detail-areas': enterDetailAreas,
    crop: crop.enter,
    comment: comment.ask,
    save: actions.save,
    move: leave.move,
    reveal: actions.reveal,
    trash: leave.trash,
    restore: leave.restore,
    purge: leave.askPurge,
  },
});

// the gallery's menu for this one frame: the phone's bar and «⋯», and the right-click menu on the image outside a side of a comparison
const frameEntries = computed(() =>
  previewMenuEntries(marked.value?.vote, actions.canRefine.value, phone.value, {
    favorite: marked.value?.favorite === true,
    trash: trashed.value ? { canPurge: canPurge.value } : null,
    hasRequest: hasRequest.value,
    canCopyImage: copyable,
    canCopyText: copyableText,
    held: held.value,
    canUpscale: canUpscale.value,
    refused: refusals.value,
    canInpaint: canInpaint.value,
    canCompareOriginal: original.value !== null,
    canRef: doors.refs.value === null,
    canDescribe: !doors.helperBusy.value,
    canParams: doors.paramsReady.value,
    anonymous: anonymous.value,
    canPurge: canPurge.value,
    inCollection: collect.id.value !== null,
    elsewhere: elsewhere.value,
  }),
);
const menuEntries = computed(() => sideMenuEntries.value ?? frameEntries.value);

// the phone's «У референси» of a model that edits from a base asks for the place first, in the shared menu's sheet: «База» is «Правити», «Референс» is «У референси»
const placeOpen = ref(false);
const placeEntries = computed(() =>
  refPlaceEntries(
    refPlaces({
      trash: trashed.value,
      hasRequest: hasRequest.value,
      area: tooling.value,
      held: held.value,
      refReason: refReason.value,
      refusals: refusals.value,
    }),
  ),
);
/** A press on the phone's bar or its «⋯». */
function onBarAction(id: FrameActionId): void {
  if (id === 'ref' && doors.editsBase.value) {
    placeOpen.value = true;
  } else {
    onMenuAction(id);
  }
}

/** The phone's long press or «⋯» point: the open frame's own menu, never a side's left from a right click. */
function onPhoneMenu(point: { x: number; y: number }): void {
  openSideMenu(null);
  menu.openAt(point, true);
}

/** A right click on the stage's picture: in a comparison it is the menu of the side clicked. */
function onStageMenu(event: MouseEvent, side: CompareSide): void {
  // painting: a right click is not the frame's menu (it also calls a live stroke off)
  if (tooling.value) {
    return;
  }
  openSideMenu(side);
  menu.openFromEvent(event);
}

/** A pick in a menu: a side's menu in a comparison acts on that side's frame, any other is the open frame's. */
function onAction(value: string, pick?: MenuPick): void {
  const catalog = catalogKindOf(value);
  if (catalog !== null) {
    // a disabled act's way out: «Знайти в каталозі» at the kind its model is missing
    void openCatalog(catalog);
  } else if (!pickFromSideMenu(value)) {
    onMenuAction(value, pick);
  }
}

const focus = usePreviewFocus({
  box,
  open: () => props.frameId !== null,
  fieldAsked: comment.wanted,
});

usePreviewKeys({
  frameId: () => props.frameId,
  box,
  stage,
  phone,
  comparing,
  hasPrevious: () => previous.value !== undefined,
  hasNext: () => next.value !== undefined,
  hasVersion: (direction) =>
    !trashed.value && neighbourVersion(card.items.value, direction) !== undefined,
  // an open menu or the question about deleting has its own keys (arrows, Esc closes the menu only)
  blocked: () =>
    menuOpen.value ||
    upscale.open.value ||
    otherModel.open.value ||
    purgeOpen.value ||
    placeDialog.open.value ||
    movePick.open.value,
  trapTab: focus.trapTab,
  // the keys of the area mode's table (Enter, Esc) are the crop mode's too
  area: {
    on: () => tooling.value,
    run: (key) => (crop.on.value ? crop.runKey(key) : area.runKey(key)),
  },
  runAction: runKey,
  show: openFrame,
  run: {
    dismiss,
    nudgeBorder,
    side: openSide,
    step: onStep,
    stepVersion,
    toggleFull: () => {
      // a Space tap after a pan of a zoomed picture switches the view; in the area mode it rests, as the plain tap does (the tools stay)
      if (!phone.value && !tooling.value) {
        setFull(!full.value);
      }
    },
  },
});

/** One notch of the wheel scales the picture under the crop frame by this much. */
const WHEEL_SCALE_STEP = 1.1;
usePreviewWheel({
  open: () => props.frameId !== null,
  phone,
  comparing,
  stage,
  phoneView,
  scalePicture: (event) => {
    if (!crop.on.value || !scalesByWheel(event)) {
      return false;
    }
    crop.scaleBy(event.deltaY < 0 ? WHEEL_SCALE_STEP : 1 / WHEEL_SCALE_STEP);
    return true;
  },
});
// the toasts stand on the axis of the viewer's floating bar while it shows
useToastAnchor({
  box,
  phone,
  state: () => [fullArea.value, comparing.value, tooling.value, props.frameId, trashed.value],
});

let stopIntents: (() => void) | undefined;
onMounted(() => {
  stopIntents = frames.onIntent((intent) => {
    if (intent.kind === 'open') {
      openFrame(intent);
    } else if (intent.kind === 'inpaint') {
      // the gallery's «Правити ділянку», or the panel's right click on its edit toggle: this frame, in the area mode
      area.ask(intent.id, intent.mask, intent.paints);
    } else if (intent.kind === 'crop') {
      // the gallery's «Обрізати…»: this frame, in the crop mode
      crop.ask(intent.id);
    } else if (intent.kind === 'comment') {
      // the gallery's «Коментар…»: this frame, with its field focused
      // a frame that is not open yet is asked for first: the wish waits for it to load, and the sheet is opened on the route that holds it
      if (props.frameId === intent.id) {
        comment.ask();
      } else {
        comment.wanted.value = true;
        emit('open', intent.id);
      }
    }
  });
});
onBeforeUnmount(() => {
  stopIntents?.();
});

/** What the info of the open frame reports, in both forms of the viewer. */
const detailOn: DetailListeners = {
  copy,
  open: openLinked,
  viewRefs: refDoor,
  retry,
  commentSave: comment.save,
  commentRemove: comment.remove,
};
</script>

<template>
  <div
    v-if="frameId !== null || cardId !== null"
    class="c-preview"
    :class="{ 'c-preview_full': fullArea }"
    data-testid="preview"
  >
    <div v-if="!phone" class="c-preview__backdrop" data-testid="preview-backdrop" @click="close" />
    <div
      ref="box"
      class="c-preview__box"
      :class="{
        'c-preview__box_phone': phone,
        'c-preview__box_full': fullArea,
        'c-preview__box_making': frameId === null,
      }"
      role="dialog"
      aria-modal="true"
      aria-labelledby="c-preview-title"
      data-sheet-key
      tabindex="-1"
      @mousedown="focus.keepFocus"
    >
      <c-preview-making
        v-if="frameId === null && cardId !== null"
        :card-id="cardId"
        @open="(id) => emit('open', id)"
        @close="emit('close')"
      />
      <template v-else-if="frameId !== null">
        <c-preview-phone
          v-if="phone && !comparing"
          ref="phoneView"
          :frame-id="frameId"
          :previous-id="previousShown"
          :next-id="nextShown"
          :counter="counter"
          :title="title"
          :frame="frame"
          :project="projectWords"
          :names="names"
          :detail-on="detailOn"
          :entries="frameEntries"
          :failed="frameQuery.isError.value"
          :info="info"
          :versions="versionCount"
          :making="onMaking ? { picture: makingPicture, size: stageSize } : null"
          :trash="trashed"
          :area="tooling"
          :room="crop.on.value"
          :hand="area.handing.value"
          :leave="leaveAs"
          @tool="routeTool"
          @close="back"
          @step="onStep"
          @update:info="(open) => emit('info', open)"
          @menu="onPhoneMenu"
          @action="onBarAction"
          @copy-params="copyParams"
          @apply-params="handOff.params"
        >
          <template #history>
            <c-preview-history
              v-if="frame !== undefined && !trashed"
              :frame="frame"
              :watching="onMaking ? making.stage.value?.jobId : null"
              @open="openFromHistory"
              @watch="making.watchJob"
            />
          </template>
          <template #edit>
            <c-preview-crop-button
              v-if="!anonymous"
              :pressed="crop.on.value"
              :reason="cropRefusal ?? undefined"
              scrim
              @click="toggleCrop"
            />
            <c-preview-area-button
              :pressed="area.on.value"
              :reason="areaRefusal ?? undefined"
              scrim
              @click="toggleArea"
            />
          </template>
          <template
            v-if="(area.started.value || crop.on.value) && frameSize !== undefined"
            #overlay="{ scale, toImage }"
          >
            <c-preview-layers
              ref="layers"
              :area="area"
              :crop="crop"
              :size="frameSize"
              :src="frameFileUrl(frameId)"
              :scale="scale"
              :to-image="toImage"
              :surfaces="surfaces"
              phone
            />
          </template>
          <template v-if="area.on.value" #size>
            <c-preview-area-foot :area="area" />
          </template>
          <template v-if="area.on.value" #title>
            <c-preview-area-title :area="area" />
          </template>
          <template v-if="tooling" #tools>
            <c-preview-area-tools v-if="area.on.value" :area="area" stacked />
            <c-preview-crop-bar v-else :crop="crop" stacked />
          </template>
        </c-preview-phone>
        <template v-else>
          <c-image-stage
            ref="stage"
            :item-key="onMaking ? `making:${making.stage.value?.jobId ?? ''}` : frameId"
            :src="onMaking ? (makingPicture ?? '') : frameFileUrl(frameId)"
            :stand-in="onMaking ? undefined : frameFileUrl(frameId, { w: 768 })"
            :size="onMaking && makingPicture === null ? undefined : stageSize"
            :empty="onMaking && makingPicture === null"
            :note="onMaking && makingPicture === null ? VERSION_WORDS.working : undefined"
            :checker="!onMaking && frame !== undefined && canHoldTransparency(frame)"
            :against="stageAgainst"
            :mode="compareMode"
            :split="split"
            :counter="comparing ? '' : counter"
            :has-previous="!comparing && !tooling && previous !== undefined"
            :has-next="!comparing && !tooling && next !== undefined"
            :full="phone ? undefined : fullArea"
            :close-kbd="fullArea ? NO_KEYS : undefined"
            :tool="tooling && !area.handing.value"
            :hand="area.handing.value"
            :keep-bar="area.on.value"
            :room="crop.on.value"
            :leave="leaveAs"
            :reserve="!comparing && (!fullArea || area.on.value)"
            :full-reason="whileTooling"
            @tool="routeTool"
            @step="onStep"
            @close="back"
            @full-area="setFull"
            @menu="onStageMenu"
            @mode="(mode) => (compareMode = mode)"
            @split="(value) => (split = value)"
            @swap="swapFrames"
          >
            <!-- on the phone the comparison's «Інформація» floats at the stage's top-right (the sheet is `c-preview-compare-sheet`) -->
            <template v-if="phone && comparing" #corner="{ scrim }">
              <c-icon-button
                icon="info"
                :label="t().info"
                :pressed="info"
                :scrim="scrim"
                @click="emit('info', true)"
              />
            </template>
            <!-- «Кадрувати…» and «Правити ділянку» over the picture, opposite «Назад» (not in a comparison) -->
            <template v-else-if="!comparing" #corner="{ scrim }">
              <div class="c-preview__corner">
                <c-preview-crop-button
                  v-if="!anonymous"
                  keyed
                  :pressed="crop.on.value"
                  :reason="cropRefusal ?? undefined"
                  :scrim="scrim"
                  @click="toggleCrop"
                />
                <c-preview-area-button
                  keyed
                  :pressed="area.on.value"
                  :reason="areaRefusal ?? undefined"
                  :scrim="scrim"
                  @click="toggleArea"
                />
              </div>
            </template>
            <!-- the one floating bar: the area mode's tools, else the card's versions (it draws nothing for a card with one version, a comparison or the trash) -->
            <template v-if="!comparing && !trashed" #bar>
              <c-preview-area-tools v-if="area.on.value" :area="area" />
              <c-preview-crop-bar v-else-if="crop.on.value" :crop="crop" />
              <c-preview-history
                v-else-if="frame !== undefined"
                :frame="frame"
                :watching="onMaking ? making.stage.value?.jobId : null"
                @open="openFromHistory"
                @watch="making.watchJob"
              />
            </template>
            <!-- the painted area, in the picture's own pixels; it stays mounted (hidden) when the user leaves the mode, so the strokes survive -->
            <template
              v-if="(area.started.value || crop.on.value) && frameSize !== undefined"
              #overlay="{ scale, toImage }"
            >
              <c-preview-layers
                ref="layers"
                :area="area"
                :crop="crop"
                :size="frameSize"
                :src="frameFileUrl(frameId)"
                :scale="scale"
                :to-image="toImage"
                :surfaces="surfaces"
              />
            </template>
            <!-- the name of the area mode at the top centre, with the kinds painted -->
            <template v-if="area.on.value" #title>
              <c-preview-area-title :area="area" />
            </template>
            <template v-if="!trashed && !anonymous" #votes="{ scrim }">
              <c-preview-stage-votes
                :comparing="comparing"
                :vote="marked?.vote"
                :favorite="marked?.favorite === true"
                :against-vote="againstFrame?.vote"
                :against-favorite="againstFrame?.favorite === true"
                :held="sideHolds"
                :scrim="scrim"
                @like="DO.like"
                @dislike="DO.dislike"
                @favorite="DO.favorite"
                @side="actOnSide"
              />
            </template>
          </c-image-stage>

          <!-- the comparison's panel: both frames' parameters, A | B; on the phone the same columns are the info sheet, owned by the viewer's route (`info`) like the single frame's, not a floating layer -->
          <c-preview-compare-sheet
            v-if="comparing && phone"
            :open="info"
            @update:open="(open) => emit('info', open)"
          >
            <c-preview-compare
              :a="frame"
              :b="againstFrame"
              :names-a="names"
              :names-b="namesB"
              :title-a="title"
              :title-b="titleB"
              @apply-params="handOff.side"
            />
          </c-preview-compare-sheet>
          <c-preview-compare
            v-else-if="comparing"
            v-show="!fullArea"
            :inert="fullArea"
            class="c-preview__compare"
            :a="frame"
            :b="againstFrame"
            :names-a="names"
            :names-b="namesB"
            :title-a="title"
            :title-b="titleB"
            @apply-params="handOff.side"
          />
          <c-preview-side
            v-else-if="!phone"
            v-show="!fullArea"
            :inert="fullArea"
            :title="title"
            :frame="frame"
            :project="projectWords"
            :names="names"
            :detail-on="detailOn"
            :can-refine="canRefine"
            :detail-reason="actions.refineReason.value"
            :ref-reason="refReason"
            :edits-base="doors.editsBase.value"
            :held="held"
            :area="area.on.value"
            :making="onMaking"
            :failed="frameQuery.isError.value"
            :trash="trashed"
            :can-purge="canPurge"
            :can-reveal="canReveal"
            :refusals="refusals"
            @catalog="openCatalog"
            @copy-params="copyParams"
            @apply-params="handOff.params"
            @ref="handOff.ref"
            @edit="handOff.edit"
            @prompt="handOff.prompt"
            @variants="handOff.variants"
            @refine="DO.detail"
            @process="actions.process"
            @upscale-to="menu.upscaleOpen"
            @save="actions.save"
            @reveal="actions.reveal"
            @keep="leave.move"
            @trash="leave.trash"
            @restore="leave.restore"
            @purge="leave.askPurge"
          />
        </template>
      </template>
    </div>
    <c-menu
      v-model:open="menuOpen"
      mode="action"
      :anchor="menuPoint"
      :by-touch="menuByTouch"
      :entries="menuEntries"
      @action="onAction"
    />
    <c-menu
      v-model:open="placeOpen"
      mode="action"
      by-touch
      :entries="placeEntries"
      @action="(place) => onMenuAction(place === 'base' ? 'edit' : 'ref')"
    />
    <c-place-dialog :dialog="placeDialog" />
    <c-move-pick :pick="movePick" />
    <c-other-model-menu :ask="otherModel" :choices="otherModelChoices" @pick="onOtherModelPick" />
    <c-upscale-menu
      :ask="upscale"
      :sizes="upscaleSizes"
      @pick="(size) => actions.process('upscale', size)"
    />
    <!-- «Нова добірка» here keeps its name: the foot is behind the viewer, and a field there would take the viewer's keys -->
    <c-collect-menu
      v-if="collect.asked.value !== null"
      v-model:open="collect.open.value"
      :point="collect.asked.value.point"
      :ids="collect.asked.value.ids"
      :by-touch="collect.asked.value.byTouch"
      keep-name
    />
    <c-confirm
      v-model:open="purgeOpen"
      :title="purgeTitle"
      :confirm-label="purgeLabel()"
      @confirm="leave.deleteForGood"
    />
  </div>
</template>

<style lang="sass" scoped>
// narrower than the box plus its two gutters, the dialog goes full-bleed
$bleed-below: size(preview-max-w) + 2 * space(6)

@mixin bleed($property, $value)
  @media (max-width: $bleed-below)
    #{$property}: $value

// the modal covers the area under the page's top bar (the bar is never covered, on the phone too): the backdrop is the page's
// scrim, the box the dialog
// the two tools over the picture's corner stand in one row, «Кадрувати…» left of «Правити ділянку»
.c-preview__corner
  display: flex
  gap: space(1)

.c-preview
  +modal-layer
  display: flex
  align-items: center
  justify-content: center
  padding: space(6)
  // narrower than the box plus its two gutters: full-bleed, so no sliver of the page behind (the
  // white «Згенерувати») shows past the box's corner through the scrim
  +bleed(padding, 0)
  +phone(padding, 0)

// «На всю область»: the dialog is the whole app area, with no gutter around it
.c-preview_full
  padding: 0

.c-preview__backdrop
  position: absolute
  inset: 0
  background: scrim()
  +animate(c-fade-in, slow)

.c-preview__box
  position: relative
  display: grid
  grid-template-columns: minmax(0, 1fr) size(preview-side)
  width: 100%
  height: 100%
  max-width: size(preview-max-w)
  // a window wider than 2200 px gives the dialog the whole width (a trial: the cap stays below it)
  +ultrawide(max-width, none)
  overflow: hidden
  outline: none
  +squircle(lg)
  +surface(panel)
  box-shadow: shadow(2)
  +animate(c-fade-in, slow)
  // the dialog is a container, not a control: after a key open it holds focus with no ring (the global `[tabindex]:focus-visible`
  // ring would run along the top bar's edge); the ring belongs to the controls reached with Tab
  &:focus-visible
    outline: none
  +bleed(border-radius, 0)
  +phone(border-radius, 0)

// «На всю область»: one column, the stage; no width limit, no radius (the side panel is hidden)
.c-preview__box_full
  grid-template-columns: minmax(0, 1fr)
  max-width: none
  border-radius: 0

// a card in the making has the stage alone: no side panel column
.c-preview__box_making
  grid-template-columns: minmax(0, 1fr)

// the phone's dialog holds one block, `c-preview-phone`, that fills it
.c-preview__box_phone
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: minmax(0, 1fr)

// the comparison's panel stands in the side panel's column, divided from the stage by the same hairline
.c-preview__compare
  +hairline(left)

// the toast clears the stage's footer («Вписати», the counter): the strip (`stage-foot()`) under the dialog's gutter and a gap; with no gutter
// (full-bleed) the strip alone; in «На всю область» the footer floats 8 px up. The phone's dialog has no stage: it sets its own offset
:global(:root:has(.c-preview .c-image-stage))
  --toast-offset: #{space(6) + stage-foot() + space(2)}
  +bleed(--toast-offset, #{stage-foot() + space(2)})

:global(:root:has(.c-preview_full .c-image-stage))
  --toast-offset: calc(#{space(2)} + #{size(slider)} + #{space(2)})

// …and, while the viewer's floating bar shows (not in «На всю область», not with nothing in it), above the bar by the gallery's gap (the page's
// `--toast-lift`, from the same `toast-lift()`: the bar stands `space(4)` over the strip, the host `space(2)`) and on the bar's axis, not the
// window's: `useToastAnchor` sets `toastAnchor` and the page's `--toast-x` steps aside for it
:global(:root:has(.c-image-stage__bar:not(.c-image-stage__off):not(:empty)))
  --toast-lift: calc(#{toast-lift(stage-foot() + space(4), 0px, stage-foot() + space(2))} + var(--viewer-bar-h))
  --toast-x: initial

// the bar's height as it is now (`--viewer-bar-h`, which the lift above adds): the versions' row, or the area tools' row, which the bar hugs
:global(:root)
  --viewer-bar-h: #{size(viewer-bar-h)}

:global(:root:has(.c-preview-area-tools))
  --viewer-bar-h: #{area-bar-h(size(slider))}
</style>
