<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import {
  frameNames,
  sizeChip,
  sizeLabel,
  tilePreviewUrl,
  useFrameStore,
  useVersionSignal,
} from '../../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../../entities/project/index.ts';
import { favoriteLabel } from '../../../features/frame-actions/index.ts';
import { focusIsVisible, isFinger, shortcutKeys, useMenuAsk } from '../../../shared/lib/index.ts';
import { CIcon, CIconButton, CTooltip, TOUCH_HINT_MS } from '../../../shared/ui/index.ts';
import { dropLivePicture, heldLivePicture } from '../live-handover.ts';
import { versionsLabel } from '../sections.ts';
import { useTileFacts } from '../tile-facts.ts';
import { tileCard } from '../tile-card.ts';
import { useTileHover } from '../tile-hover.ts';
import CGalleryTileActions from '../c-gallery-tile-actions/index.vue';
import CGalleryTileCard from '../c-gallery-tile-card/index.vue';
import CGalleryWork from '../c-gallery-work/index.vue';

import type { Keycaps } from '../../../shared/lib/index.ts';
import type { IconName } from '../../../shared/ui/index.ts';
import type { FrameEntry, PendingEntry } from '../sections.ts';
import type { EngineState } from '@onart/contracts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-tile :entry :width :height :ratio :selected :tab-stop :touch :crowd />` — one finished
 * frame in the gallery: its WebP preview at the tile's size × the screen's pixel ratio, in a box of
 * known size so nothing reflows. One row of two glass chips floats at the bottom, 8 px from the edges, always shown, never hidden by the pointer, both
 * of one height on the PC (36 px; on a touch screen the actions chip is 40 and a status mark a plain 24 px glass square).
 * The ACTIONS chip at the left holds the toggles: «Подобається», «Не подобається» and the «Обране» star (an outline icon in grey while off,
 * the filled one in white while on; a vote is its own state, so a filled thumb takes the vote off), then the comment button (`comment`: the
 * outline bubble while the frame has no comment, the filled white one while it has; it has no `aria-pressed`, so its accessible name carries
 * the comment, «Коментар: <text>»; a press never takes the comment off but opens the viewer at its field; its tooltip says the comment, three
 * lines at most), then on a touch screen «⋯» (the whole frame menu, `menu` with its third argument saying it came from a finger, so the menu lights no row).
 * It is 36 px high with 28 px buttons 4 px apart (40 and 32 on a touch screen), the track's `radius(sm)` squircle with the buttons inside on `radius(xs)`, the raised surface
 * translucent over a blur, and opaque while the pointer or the keyboard's visible focus is on the tile (never for being selected). It holds everything or, where the whole chip does not fit beside the MARKS chip (container queries on the tile's width from the
 * same sizes in Sass, per kind of chip and count of marks), only «⋯», which opens the frame menu (the right-click menu on the PC): no button
 * drops by itself, and nothing of its state moves to the other chip: the menu holds the vote, the star and the comment. A press on the chip, its padding too, never selects, opens, holds or carries the tile (a click outside the drawn button is
 * swallowed, so the hit area is the drawn box). In the anonymous session the chip has no votes and no star: the comment alone. In the trash
 * view (`trash`) it holds «Відновити» and, while `canPurge` (the PC alone), «Видалити назавжди» (red), and no votes or comment. While work
 * on the card's next version runs (`entry.work`) the tile draws it over the picture with the same part a pending tile does
 * (`c-gallery-work`: the live preview coming into focus, its one status chip «2 / 4 · 62 %», a × that cancels the job) and none of its own chips.
 * «Застосувати параметри» (not on a frame with no request, nor in the trash, nor while several frames are selected, `crowd`; a touch screen's long-press
 * menu holds it) is the CORNER chip: a square of the chips' height at the top right, the same inset, the same glass (solid), drawn only under the pointer or the
 * keyboard's visible focus (never for a selection, never while the tile is carried).
 * The MARKS chip at the right holds statuses only, in order: the terminal of a frame an agent made (plain gallery only: a group's
 * head says it for its tiles), the `upload` of a picture the user uploaded («Завантажено», not in the trash view), the card's versions
 * with their count, a pulsing `describe` mark while a vision model reads the frame («Промт із зображення»,
 * `useFrameStore().describing`), and a cutout's `transparent` icon. One icon makes a square chip; with no mark there is no chip at rest; where the whole chip does not fit beside
 * «⋯» it is not drawn (the menu holds what it says). On
 * the PC, under the pointer, the chip shows the frame's size before its icons («2048» of a square picture, «1024×1536» of any other) where the
 * row has room for it beside the actions chip as it stands; a touch screen shows none. The picture carries a hint (`c-tooltip` card on a layer
 * under the chips; `c-gallery-tile-card`): the file name and the date the picture was made, one row of the model, the ratio the request set and the steps (icons, no labels),
 * one row of what was done to the frame since (the steps, the one in work last) and the prompt in up to three
 * lines cut with «…»; Shift held shows all of it (`tileCard`; the frame and its card's rows come from `useTileFacts`, fetched only for the tile under the pointer).
 * A finger's long press that selects the tile shows the same card over it (no Shift remark) until the finger has lifted and the hint's time is out.
 * The terminal mark's tooltip names the agent (`entry.agentHint`). The parent places it (absolutely: the chips anchor to it). Pointer, key and
 * drag events go up. A finger's tap goes up as `tap` and its long press as `hold` (never the browser's own menu). The hint shows for keyboard
 * focus (`:focus-visible`) as for the pointer.
 */
const props = withDefaults(
  defineProps<{
    entry: FrameEntry;
    /** The tile's box in CSS pixels. */
    width: number;
    height: number;
    /** Device pixels per CSS pixel, to pick the preview size. */
    ratio: number;
    selected: boolean;
    /** The one tile that takes Tab (the rest are reached by the arrow keys). */
    tabStop: boolean;
    /** The screen has no hover: the like is always drawn and a long press opens the menu. */
    touch: boolean;
    /** Several frames are selected: no quick actions on the tiles. */
    crowd: boolean;
    /** The tile is in the trash view: no votes, the quick actions put it back or delete it for good. */
    trash?: boolean;
    /** This device may delete frames for good. */
    canPurge?: boolean;
    /** The project's folder is gone: a picture that does not load is drawn as the lost mark, not the browser's broken glyph. */
    lost?: boolean;
    /** The pointer carries this frame (a carry or a reorder): the tile dims, the picture stays. */
    carried?: boolean;
    /** A carried frame rests on this tile and the reorder is about to start: a quiet ring says so. */
    holding?: boolean;
    /** The studio's queue is paused: the work on the tile says «пауза» for the frames that wait. */
    paused?: boolean;
    /** The engine's state, for the work on the tile (the row reads it once). */
    engineState?: EngineState | undefined;
    /** The memory window's word for a part the work waits for whose load failed (`failedWordOf`); absent while none failed. */
    failure?: string | null | undefined;
  }>(),
  { trash: false, canPurge: false, lost: false, carried: false, holding: false, paused: false },
);

// the picture of a lost project did not load: the tile draws the lost mark in its place
const pictureFailed = ref(false);
const pictureLost = computed(() => props.lost && pictureFailed.value);

const emit = defineEmits<{
  /** A click of the mouse or the keyboard; the parent reads the modifier keys and decides what it selects. */
  pick: [entry: FrameEntry, event: MouseEvent];
  /** A finger's tap (`touchIntent`: opens the frame, or adds / removes it while something is selected). */
  tap: [entry: FrameEntry];
  /** A finger rested on the tile (a long press: selects it, `touchIntent`). */
  hold: [entry: FrameEntry];
  open: [entry: FrameEntry];
  like: [entry: FrameEntry];
  dislike: [entry: FrameEntry];
  favorite: [entry: FrameEntry];
  params: [entry: FrameEntry];
  restore: [entry: FrameEntry];
  purge: [entry: FrameEntry];
  /** The context menu was asked for, at this point of the screen; `byTouch` when a finger or pen did it (no row takes focus). */
  menu: [entry: FrameEntry, point: { x: number; y: number }, byTouch: boolean];
  /** The comment button was pressed: the parent opens the viewer with the focus in the comment field. */
  comment: [entry: FrameEntry];
  /** The pointer is on the tile, or the keyboard's focus is (`:focus-visible`: the hint shows for it too). */
  hover: [entry: FrameEntry, over: boolean];
  /** A mouse press that may become a carry of the frame (the parent decides the ids and starts it with `startCarry`). */
  carry: [entry: FrameEntry, event: PointerEvent];
  /** The × of the work on the tile was pressed: cancel that job. */
  cancel: [entry: PendingEntry];
  /** The skip button of the work on the tile was pressed: finish that job's frame from the steps done so far. */
  skip: [entry: PendingEntry];
}>();

const frames = useFrameStore();
const facts = useTileFacts();
// an edit added a version to this card: its versions chip pulses a few times (`animationend` ends it), the one feedback besides the toast
const versionSignal = useVersionSignal();
const pulsing = ref(false);
watch(
  () => versionSignal.seq,
  () => {
    pulsing.value = versionSignal.card === props.entry.cardId;
  },
);
// the keyboard (not a click) put focus on the tile: its hint and its toggles show as they do under the pointer. A click on a
// toggle leaves the focus on that button, so focus alone would keep the toggles out after the pointer has gone
const keyed = ref(false);
// a finger rests on the tile (a long press, which also selects it): the hint's card stands over the tile until the finger has lifted
const held = ref(false);
let releaseTimer = 0;
/** The finger has lifted and the hint's time is out (or another press began): the card goes and the store lets the frame go. */
function endHold(): void {
  clearTimeout(releaseTimer);
  releaseTimer = 0;
  if (held.value) {
    held.value = false;
    if (!over.value && !keyed.value) {
      emit('hover', props.entry, false);
    }
  }
}
// Shift is held while the pointer is on the tile: the hint shows the whole prompt
const { over, whole, setOver } = useTileHover((value) => {
  emit('hover', props.entry, value || keyed.value);
});
const hit = ref<HTMLElement | null>(null);
const root = ref<HTMLElement | null>(null);
const image = ref<HTMLImageElement | null>(null);
const agentMark = ref<HTMLElement | null>(null);
const uploadMark = ref<HTMLElement | null>(null);

const src = computed(() => tilePreviewUrl(props.entry.id, props.width, props.height, props.ratio));

// the last live picture of the job that made this frame stays over the tile until the frame's own picture is decoded, so the work
// hands over to the finished picture with no blank between them (`live-handover.ts`)
const handedOver = computed(() => heldLivePicture(props.entry.jobId));
function pictureIsDrawn(): boolean {
  return image.value?.complete === true && image.value.naturalWidth > 0;
}
function releaseHandedOver(): void {
  const job = props.entry.jobId;
  if (job !== undefined) {
    dropLivePicture(job);
  }
}
/** The tile's own picture arrived: once it has decoded, the handed-over one goes. */
async function onPictureLoaded(): Promise<void> {
  try {
    await image.value?.decode?.();
  } catch {
    // an undecodable picture shows nothing either way; the handed-over one must not stay for ever
  }
  releaseHandedOver();
}
/** The tile's own picture did not load: the handed-over one goes too, so a stale live picture never stands for the frame. */
function onPictureFailed(): void {
  pictureFailed.value = true;
  releaseHandedOver();
}
watch(
  handedOver,
  (picture) => {
    if (picture !== null && pictureIsDrawn()) {
      releaseHandedOver();
    }
  },
  { flush: 'post' },
);
// a carried tile is dim and the pointer holds its frame: its bar stays glass; a selection opens no bar
const hot = computed(() => !props.carried && (over.value || keyed.value));
const liked = computed(() => props.entry.vote === 'like');
const disliked = computed(() => props.entry.vote === 'dislike');
const favorite = computed(() => props.entry.favorite === true);
// the anonymous session has no votes and no «Обране»: the tile draws neither
const anonymous = useScopeAnonymous();
const voting = computed(() => !props.trash && !anonymous.value);
// the quick actions of the bar: in the trash view «Відновити» and, while `canPurge`, «Видалити назавжди»; none while several frames are selected
const acting = computed(() => !props.crowd && props.trash);
// «Застосувати параметри» has the corner chip: the PC's pointer (a touch screen's long-press menu holds it), a frame that has a request,
// not in the trash, not while several frames are selected; it opens with the pointer or the keyboard's focus on the tile, as the bar turns solid
// the work on the card has the tile (its words, its ×): no chips
const working = computed(() => props.entry.work !== undefined);
const corner = computed(
  () =>
    hot.value &&
    !working.value &&
    !props.crowd &&
    !props.trash &&
    !props.touch &&
    props.entry.hasParams,
);
// the comment button: on every device, in the anonymous session too (its menu has «Коментар…»); the trash has no comment act
const commentable = computed(() => !props.trash);
const barShown = computed(
  () => !working.value && (commentable.value || acting.value || props.touch),
);
const commented = computed(() => props.entry.comment !== null);
// the button has no `aria-pressed` to say its state: its name carries the comment
const commentLabel = computed(() =>
  props.entry.comment === null ? t().tile.comment : t().tile.commentWith(props.entry.comment),
);
// what the actions chip holds, for the fit (the styles' `data-acts`): how many buttons (the vote, the comment, the one or two of the trash,
// «⋯» on a touch screen). Where the whole chip does not fit beside the marks chip it is «⋯» alone, and the rest hides together
const actsKey = computed(() => {
  const action = acting.value ? (props.canPurge ? 2 : 1) : 0;
  const buttons =
    (voting.value ? 3 : 0) + (commentable.value ? 1 : 0) + action + (props.touch ? 1 : 0);
  return String(buttons);
});
/** A toggle of the bar: the vote, the other vote, the «Обране» star; its filled icon shows while it is set. */
interface TileToggle {
  name: 'like' | 'dislike' | 'favorite';
  icon: IconName;
  label: string;
  kbd: Keycaps;
  pressed: boolean;
  run: () => void;
}
const toggles = computed<TileToggle[]>(() => [
  {
    name: 'like',
    icon: 'thumb-up',
    label: w().web.features.frameActions.rows.like,
    kbd: shortcutKeys('frame.like'),
    pressed: liked.value,
    run: () => emit('like', props.entry),
  },
  {
    name: 'dislike',
    icon: 'thumb-down',
    label: w().web.features.frameActions.rows.dislike,
    kbd: shortcutKeys('frame.dislike'),
    pressed: disliked.value,
    run: () => emit('dislike', props.entry),
  },
  {
    name: 'favorite',
    icon: 'favorite',
    label: favoriteLabel(favorite.value),
    kbd: shortcutKeys('frame.favorite'),
    pressed: favorite.value,
    run: () => emit('favorite', props.entry),
  },
]);
// the card's versions (a card of one frame has none) and a cutout's transparency
const versions = computed(() => (props.entry.versions > 1 ? props.entry.versions : undefined));
const cutout = computed(() => props.entry.badge?.cutout === true);
// a cutout's mark is its icon, then its long side where it is known; the fit reads the text's width by its length (`2` for «2K», `4` for any other)
const cutoutSize = computed(() => (cutout.value ? (props.entry.badge?.size ?? null) : null));
const cutoutChars = computed<0 | 2 | 4>(() => {
  if (cutoutSize.value === null) {
    return 0;
  }
  return cutoutSize.value.length <= 2 ? 2 : 4;
});
// a vision model is reading this frame («Промт із зображення»): the wait shows on the tile, since the panel may be hidden
const reading = computed(() => frames.describing === props.entry.id);
// the trash view puts its own arrow on the tile («Відновити»); a second one, «Завантажено», would be a second up-arrow
const uploaded = computed(() => props.entry.uploaded && !props.trash);
const marked = computed(
  () =>
    props.entry.agent ||
    uploaded.value ||
    versions.value !== undefined ||
    reading.value ||
    cutout.value,
);
// the marks at rest, for the fit (the styles' `data-marks`): how many, with `v` where one is the versions (a count beside its icon) and `c2` / `c4`
// where one is a cutout with its size (a text of two or four characters beside its icon)
const marksKey = computed(() => {
  const count =
    Number(props.entry.agent) +
    Number(uploaded.value) +
    Number(versions.value !== undefined) +
    Number(reading.value) +
    Number(cutout.value);
  const text = cutoutChars.value === 0 ? '' : `c${String(cutoutChars.value)}`;
  return `${String(count)}${versions.value === undefined ? '' : 'v'}${text}`;
});
// a touch screen has no size under the pointer and no mark makes a chip of it: the chip stands where it has something to hold
const marksShown = computed(() => !working.value && (marked.value || !props.touch));
const chromeShown = computed(() => barShown.value || marksShown.value);
// the size under the pointer: «2048» of a square picture, «1024×1536» of any other; the styles show it where the row has the room
const sizeText = computed(() => sizeChip(props.entry));
const sizeKey = computed(() => (props.entry.width === props.entry.height ? 'sq' : 'wh'));
const sizeEl = ref<HTMLElement | null>(null);
/** The size stands on the tile only where its row has room (the fit's styles): where it does not, the hint says it. */
const sizeUnseen = (): boolean =>
  sizeEl.value === null || getComputedStyle(sizeEl.value).display === 'none';
// the hint: the tile's size alone until the pointer is on it and the frame has come (a text is never empty, so the bubble arms at
// the first move), then the hovered frame's card; a tile the pointer is not on keeps the same text and no card, so only the hovered
// tile re-renders
const tip = computed(() => {
  const frame =
    (over.value || keyed.value || held.value) && facts.hovered.value?.id === props.entry.id
      ? facts.hovered.value
      : undefined;
  // the card waits for the request its ratio comes from (an imported picture has none to wait for) and for the card's rows its steps come from
  const asked = facts.hoveredRequest.value;
  const rows = facts.hoveredRows.value;
  if (frame === undefined || asked?.id !== frame.id || rows === undefined) {
    return null;
  }
  const model = facts.models.value.find((item) => item.id === props.entry.model);
  return tileCard(frame, frameNames(model, frame), whole.value, {
    where: facts.projectLine(frame.projectId),
    request: { aspect: asked.request?.aspect, offered: model?.aspects },
    size: sizeUnseen() ? sizeText.value : undefined,
    rows,
    models: facts.models.value,
    work: props.entry.work,
  });
});
const tipText = computed(() => tip.value?.text ?? sizeLabel(props.entry));
const label = computed(() => {
  const state = [
    props.trash ? t().tile.inTrash : '',
    props.trash ? (props.entry.trashSource ?? '') : '',
    liked.value ? t().tile.liked : '',
    disliked.value ? t().tile.disliked : '',
    props.entry.comment === null ? '' : t().tile.commented,
  ];
  return [w().web.shared.lib.plural.framesWord(1), ...state.filter((word) => word !== '')].join(
    ', ',
  );
});

function onFocusIn(event: FocusEvent): void {
  const el = event.target;
  if (el === event.currentTarget && el instanceof Element && focusIsVisible(el) && !keyed.value) {
    keyed.value = true;
    if (!over.value) {
      emit('hover', props.entry, true);
    }
  }
}

function onFocusOut(): void {
  if (keyed.value) {
    keyed.value = false;
    if (!over.value) {
      emit('hover', props.entry, false);
    }
  }
}

// a right click asks for the menu (`useMenuAsk` of `shared/lib`); a finger resting on the tile selects it, so the
// browser's own menu that follows it is stopped and ours is opened by the tile's «⋯» alone
const { onContextMenu, press } = useMenuAsk(
  (point, byTouch) => {
    emit('menu', props.entry, point, byTouch);
  },
  0,
  () => {
    held.value = true;
    emit('hover', props.entry, true);
    emit('hold', props.entry);
  },
);

// the pointer of the press that is still to become a click (a finger's click is a tap), and of the last one (a finger's double click is not an open)
let finger = false;
let lastFinger = false;

// a finger or pen starts the long press; a mouse may start a carry (`pointer-drag.ts` refuses the rest)
function onPointerDown(event: PointerEvent): void {
  endHold();
  finger = isFinger(event.pointerType);
  lastFinger = finger;
  press.start(event);
  emit('carry', props.entry, event);
}

/** The finger lifted: the card of a long press stays for the hint's time, as the hints of the other controls do. */
function onPointerUp(): void {
  press.end();
  if (held.value) {
    clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(endHold, TOUCH_HINT_MS);
  }
}

function onPointerCancel(): void {
  finger = false;
  onPointerUp();
}

function onClick(event: MouseEvent): void {
  const byFinger = finger;
  finger = false;
  if (press.consume()) {
    return;
  }
  if (byFinger) {
    emit('tap', props.entry);
  } else {
    emit('pick', props.entry, event);
  }
}

// a double tap is two taps (they may select), never a double click that opens
function onDoubleClick(): void {
  if (!lastFinger) {
    emit('open', props.entry);
  }
}

// the browser may snap a box to whole pixels and hit the button 0.5 px outside what is drawn: a pointer's click that lands outside
// its button's drawn box stays on the bar (a keyboard's has no position, `detail` 0)
function onBarClick(event: MouseEvent): void {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (button === null || event.detail === 0) {
    return;
  }
  const box = button.getBoundingClientRect();
  const inside =
    event.clientX >= box.left &&
    event.clientX < box.right &&
    event.clientY >= box.top &&
    event.clientY < box.bottom;
  if (!inside) {
    event.stopPropagation();
  }
}

// «⋯»: the whole frame menu from the button's corner (a sheet on the phone ignores the point)
function onMore(event: MouseEvent): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  emit('menu', props.entry, { x: box.right, y: box.bottom }, true);
}

onBeforeUnmount(() => {
  // a tile that scrolls out of view drops its picture: the browser cancels a load still on its way
  image.value?.removeAttribute('src');
  // a removed node fires no focusout: the store must not keep this frame as the key target (`useTileHover` ends the pointer's
  // hover itself, but its report keeps `keyed`)
  if (keyed.value || held.value) {
    emit('hover', props.entry, false);
  }
  clearTimeout(releaseTimer);
  held.value = false;
  keyed.value = false;
});
</script>

<template>
  <div
    ref="root"
    class="c-gallery-tile"
    :class="{
      'c-gallery-tile_selected': selected,
      'c-gallery-tile_carried': carried,
      'c-gallery-tile_holding': holding,
      'c-gallery-tile_checker': entry.transparent,
      'c-gallery-tile_working': entry.work !== undefined,
    }"
    role="button"
    :tabindex="tabStop ? 0 : -1"
    :aria-label="label"
    :aria-pressed="selected"
    draggable="false"
    :data-tile-key="entry.key"
    @click="onClick"
    @dblclick="onDoubleClick"
    @contextmenu="onContextMenu"
    @mouseenter="setOver(true)"
    @mouseleave="setOver(false)"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
    @pointerdown="onPointerDown"
    @pointermove="press.move"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
  >
    <img
      v-if="!pictureLost"
      ref="image"
      class="c-gallery-tile__image"
      :src="src"
      :width="width"
      :height="height"
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      @load="onPictureLoaded"
      @error="onPictureFailed"
    />
    <span v-else class="c-gallery-tile__lost" data-testid="tile-lost" aria-hidden="true">
      <c-icon name="project-lost" />
    </span>
    <!-- the work's last live picture, over the frame's own until that has decoded: the hand-over has no blank in it -->
    <img
      v-if="handedOver !== null"
      class="c-gallery-tile__image c-gallery-tile__handover"
      :src="handedOver"
      alt=""
      draggable="false"
      data-testid="tile-handover"
    />
    <!-- the pointer's ground for the hint: under the buttons and marks, so they keep their own hints -->
    <span ref="hit" class="c-gallery-tile__hit" aria-hidden="true">
      <c-tooltip :target="hit" :focus-host="root" :text="tipText" :card="tip !== null">
        <template v-if="tip !== null" #default
          ><c-gallery-tile-card :card="tip" :touch="touch"
        /></template>
      </c-tooltip>
    </span>
    <c-gallery-work
      v-if="entry.work !== undefined"
      :entry="entry.work"
      :paused="paused"
      :touch="touch"
      :over="hot"
      :engine-state="engineState"
      :failure="failure"
      tile
      @cancel="(work) => emit('cancel', work)"
      @skip="(work) => emit('skip', work)"
    />
    <!-- «Застосувати параметри» in its own square chip at the top right, as high as the bottom chips: under the pointer and the keyboard's
         focus only, never on a selection. A press on its padding is its own, as the bottom chips' -->
    <div
      v-if="corner"
      class="c-gallery-tile__corner c-gallery-tile__chip_solid"
      data-testid="tile-corner"
      @pointerdown.stop
      @click.capture="onBarClick"
      @click.stop
      @dblclick.stop
    >
      <c-icon-button
        icon="params-apply"
        :label="w().web.features.frameActions.rows.params"
        data-testid="tile-params"
        :kbd="shortcutKeys('frame.params')"
        tabindex="-1"
        @click="emit('params', entry)"
      />
    </div>
    <!-- the bottom row: the actions chip at the left, the marks chip at the right. Where the whole actions chip does not fit beside the marks
         chip the styles hide it but «⋯» (`data-acts`, `data-marks` and `data-size` are what the container queries read). A press on a chip's
         padding is its own: the tile behind does not select, open, hold or carry -->
    <div
      v-if="chromeShown"
      class="c-gallery-tile__chrome"
      :class="{ 'c-gallery-tile__chrome_touch': touch }"
      :data-acts="actsKey"
      :data-marks="marksKey"
      :data-size="sizeKey"
      :data-row-free="
        touch
          ? 'a finger’s 40 px actions chip and the plain 24 px status mark stand on one centre'
          : undefined
      "
      data-testid="tile-chrome"
    >
      <div
        v-if="barShown"
        class="c-gallery-tile__bar"
        :class="{ 'c-gallery-tile__chip_solid': hot, 'c-gallery-tile__bar_touch': touch }"
        data-testid="tile-bar"
        @pointerdown.stop
        @click.capture="onBarClick"
        @click.stop
        @dblclick.stop
      >
        <span class="c-gallery-tile__items">
          <template v-if="voting">
            <c-icon-button
              v-for="toggle in toggles"
              :key="toggle.name"
              :class="`c-gallery-tile__toggle_${toggle.name}`"
              :icon="toggle.icon"
              :label="toggle.label"
              :kbd="toggle.kbd"
              :pressed="toggle.pressed"
              quiet
              tip-above
              tabindex="-1"
              :data-testid="`tile-toggle-${toggle.name}`"
              @click="toggle.run"
            />
          </template>
          <!-- a state button, not a toggle: a press never takes the comment off, so it has no aria-pressed; it opens the viewer at the field -->
          <c-icon-button
            v-if="commentable"
            class="c-gallery-tile__comment"
            :class="{ 'c-gallery-tile__comment_set': commented }"
            :icon="commented ? 'comment-filled' : 'comment'"
            :label="commentLabel"
            :hint="entry.comment ?? undefined"
            :hint-lines="3"
            :kbd="shortcutKeys('frame.comment')"
            tip-above
            tabindex="-1"
            data-testid="tile-comment"
            @click="emit('comment', entry)"
          />
          <c-gallery-tile-actions
            v-if="acting"
            class="c-gallery-tile__actions"
            :can-purge="canPurge"
            @restore="emit('restore', entry)"
            @purge="emit('purge', entry)"
          />
        </span>
        <!-- «⋯» opens the whole frame menu: always on a touch screen (it has no right click), on the PC where the chip does not fit -->
        <c-icon-button
          class="c-gallery-tile__more"
          icon="more"
          :label="t().tile.menu"
          tip-above
          tabindex="-1"
          data-testid="tile-more"
          @click="onMore"
        />
      </div>
      <div
        v-if="marksShown"
        class="c-gallery-tile__marks"
        :class="{
          'c-gallery-tile__marks_has': marked,
          'c-gallery-tile__chip_solid': hot,
        }"
        data-testid="tile-marks"
      >
        <span
          v-if="!touch"
          ref="sizeEl"
          class="c-gallery-tile__size"
          aria-hidden="true"
          data-testid="tile-size"
          >{{ sizeText }}</span
        >
        <span
          v-if="entry.agent"
          ref="agentMark"
          class="c-gallery-tile__mark"
          data-testid="tile-agent"
        >
          <c-icon name="terminal" />
          <c-tooltip :target="agentMark" :text="entry.agentHint" no-long-press />
        </span>
        <span
          v-if="uploaded"
          ref="uploadMark"
          class="c-gallery-tile__mark"
          data-testid="tile-uploaded"
        >
          <c-icon name="imported" />
          <c-tooltip :target="uploadMark" :text="w().common.downloaded" no-long-press />
        </span>
        <span
          v-if="versions !== undefined"
          class="c-gallery-tile__mark c-gallery-tile__versions"
          :class="{ 'c-gallery-tile__versions_pulse': pulsing }"
          role="img"
          :aria-label="versionsLabel(versions)"
          data-testid="tile-versions"
          @animationend="pulsing = false"
        >
          <c-icon name="versions" /><span class="c-gallery-tile__count">{{ versions }}</span>
        </span>
        <span
          v-if="reading"
          class="c-gallery-tile__mark c-gallery-tile__mark_busy"
          data-testid="tile-describing"
          role="status"
          :aria-label="facts.readingWord.value"
        >
          <c-icon name="describe" />
        </span>
        <span
          v-if="cutout"
          class="c-gallery-tile__mark"
          :class="{ [`c-gallery-tile__cutout_${String(cutoutChars)}`]: cutoutChars > 0 }"
          role="img"
          :aria-label="
            cutoutSize === null
              ? w().common.noBackground
              : `${w().common.noBackground}, ${cutoutSize}`
          "
          data-testid="tile-cutout"
        >
          <c-icon name="transparent" />
          <span v-if="cutoutSize !== null" class="c-gallery-tile__count">{{ cutoutSize }}</span>
        </span>
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the chips: the bottom row's two, 8 px from the tile's edges, the actions at the left and the marks at the right, and the corner's one
$edge: space(2)
// a chip's padding and the gap between its items; the least room kept between the two chips
$pad: space(1)
$gap: space(1)
$between: space(2)
// a chip is a button and the padding round it: a control-md high (36 px, buttons 28), a control-lg on a touch screen (40 px, buttons 32);
// a touch screen's marks are statuses, not buttons: a control-xs glass mark (24 px) with no padding
$chip-h: size(control-md)
$chip-h-touch: size(control-lg)
$mark-touch: size(control-xs)
$btn: $chip-h - 2 * $pad
$btn-touch: $chip-h-touch - 2 * $pad
// the versions mark is its icon's square and half of one more for the count; the size under the pointer is a text of tabular figures at about
// 12 px with 4 px of room at both sides (the widest square size has four figures, any other one nine characters)
$count: .5
$digit: 8px
$size-pad: space(1)
$versions-w: $btn * (1 + $count)
$versions-w-touch: $mark-touch * (1 + $count)
$versions-pad: ($btn - size(icon)) * .5
$versions-pad-touch: ($mark-touch - size(icon)) * .5
// a cutout's mark with its size: its icon's square and the text of two («2K») or four characters
$cutout-w-2: $btn + 2 * $digit
$cutout-w-4: $btn + 4 * $digit
$cutout-w-2-touch: $mark-touch + 2 * $digit
$cutout-w-4-touch: $mark-touch + 4 * $digit

// the width of an actions chip of `$n` buttons of `$item`; none without a button
@function acts-w($n, $item)
  @if $n == 0
    @return 0
  @return 2 * $pad + $n * $item + ($n - 1) * $gap

// the width of a marks chip of `$marks` marks (`$versions` of them with a count, and one with a cutout's size of `$cut` characters, 0: none)
// and the text `$text` wide of the size (0: none); a chip with neither has no width
@function marks-w($marks, $versions, $cut, $text, $item, $mpad: $pad)
  $w: 0
  @if $marks > 0
    $w: 2 * $mpad + $marks * $item + $versions * $item * $count + $cut * $digit + ($marks - 1) * $gap
  @if $text > 0
    @if $w == 0
      $w: 2 * $mpad
    @else
      $w: $w + $gap
    $w: $w + 2 * $size-pad + $text
  @return $w

// the narrowest tile that holds the two chips, the least room between them and the edges
@function room($acts, $marks)
  $w: 2 * $edge + $acts + $marks
  @if $acts > 0 and $marks > 0
    $w: $w + $between
  @return $w

// the tile's width in range syntax, so a fractional width never falls between two rules
=below($hi)
  @container tile (width < #{$hi})
    @content

=above($lo)
  @container tile (width >= #{$lo})
    @content

=between($lo, $hi)
  @container tile (#{$lo} <= width < #{$hi})
    @content

// The fit. The row says what its chips hold by `data-acts` (the actions chip's buttons), `data-marks` (the marks at rest, a `v` where one is
// the versions) and `data-size` (the shape of the size's text), and a container query on the tile's width, from the sizes above, sets custom
// properties on the row that its parts read:
//   --tile-items  the actions' buttons (`none`: they hide, «⋯» alone stands for them)
//   --tile-more   «⋯» on the PC (a touch screen's always shows)
//   --tile-marks  `none`: the marks chip does not fit beside «⋯» and goes whole (the menu holds what it said)
//   --tile-size   the size under the pointer (and the marks chip that holds it)
// One rule per kind of chip: the kinds a tile can have are `$pc-kinds` and `$touch-kinds` (the count of buttons), and a test keeps `actsKey` to them.
=fold($row, $kinds, $item, $size-too, $mark: $item, $mpad: $pad)
  @each $buttons in $kinds
    $acts: acts-w($buttons, $item)
    // the actions chip folded: «⋯» alone (a row with no actions chip has nothing to fold)
    $more: acts-w(min($buttons, 1), $item)
    @for $marks from 0 through 5
      @each $versions in (0, 1)
        @each $cut in (0, 2, 4)
          @if ($versions == 0 and $cut == 0) or $marks > 0
            $marks-tag: '#{$marks}'
            @if $versions == 1
              $marks-tag: '#{$marks}v'
            @if $cut > 0
              $marks-tag: '#{$marks-tag}c#{$cut}'
            $at: '#{$row}[data-acts="#{$buttons}"][data-marks="#{$marks-tag}"]'
            $whole: room($acts, marks-w($marks, $versions, $cut, 0, $mark, $mpad))
            @if $buttons > 0
              #{$at}
                +below($whole)
                  --tile-items: none
                  --tile-more: flex
            // folded, the marks chip stays where it fits beside «⋯» and goes whole where it does not
            @if $marks > 0
              #{$at}
                +below(min($whole, room($more, marks-w($marks, $versions, $cut, 0, $mark, $mpad))))
                  --tile-marks: none
            @if $size-too
              @each $shape, $chars in (sq: 4, wh: 9)
                // the size under the pointer where the row has room for it beside the chip as it stands, whole or folded
                $folded-with: room($more, marks-w($marks, $versions, $cut, $chars * $digit, $mark, $mpad))
                +can-hover
                  .c-gallery-tile:hover #{$at}[data-size='#{$shape}']
                    +above(room($acts, marks-w($marks, $versions, $cut, $chars * $digit, $mark, $mpad)))
                      --tile-size: flex
                  @if $folded-with < $whole
                    .c-gallery-tile:hover #{$at}[data-size='#{$shape}']
                      +between($folded-with, $whole)
                        --tile-size: flex

// the PC's chips: the actions with the vote and the comment; the anonymous session's (the comment alone) and the trash's («Відновити»); the trash's
// with «Видалити назавжди»; none (the trash with several frames selected)
$pc-kinds: (4, 2, 1, 0)
+fold('.c-gallery-tile__chrome:not(.c-gallery-tile__chrome_touch)', $pc-kinds, $btn, true)
// a touch screen's: with «⋯» as the last button and no size under the pointer
$touch-kinds: (5, 2, 1)
+fold('.c-gallery-tile__chrome_touch', $touch-kinds, $btn-touch, false, $mark-touch, 0)

// a picture in a fixed box; the tile answers to its own size (width and height: the parent gives both), so the chips fold where their room is short
.c-gallery-tile
  overflow: hidden
  container: tile / size
  +squircle(sm)
  background: surface(panel)
  cursor: pointer
  user-select: none
  // a finger resting on the tile selects it: no callout, no text selection
  -webkit-touch-callout: none

// a picture that can hold transparency lies on the low-contrast checkerboard, still in its tile; only the viewer pins it
.c-gallery-tile_checker
  +checker

// carried by the pointer: the tile stays and dims, the picture stays, the pointer's badge is the pointer's
.c-gallery-tile_carried
  opacity: .4

// a carried frame rests here and the reorder is about to start: a quiet ring, an outline so nothing shifts
.c-gallery-tile_holding
  outline: size(ring) solid icon-ink(3)
  outline-offset: size(hairline)

// selection is the accent ring outside the picture, like keyboard focus
.c-gallery-tile_selected,
.c-gallery-tile:focus-visible
  +focus-ring

.c-gallery-tile__hit
  position: absolute
  inset: 0

.c-gallery-tile__image
  display: block
  width: 100%
  height: 100%
  object-fit: cover
  pointer-events: none

// the work's last live picture lies over the frame's own, in its box, until that has decoded
.c-gallery-tile__handover
  position: absolute
  inset: 0

// a picture of a lost project that did not load: the folder with an ✕, quiet, in the middle of the tile's box
.c-gallery-tile__lost
  display: flex
  align-items: center
  justify-content: center
  width: 100%
  height: 100%
  color: text-ink(3)
  pointer-events: none

// the row of chips, always shown: the actions at the left, the marks at the right, 8 px from the edges, on one centre (a finger's actions chip is
// taller than its status mark). It takes no press itself (the chips do)
.c-gallery-tile__chrome
  position: absolute
  right: $edge
  bottom: $edge
  left: $edge
  display: flex
  align-items: center
  justify-content: space-between
  pointer-events: none

// the chips: one line of the floating bars' glass (the raised surface, translucent, over a blur), as wide as their items, with the
// corner of the sliders and toggles (the track's `radius(sm)` squircle); each turns opaque while the bar would be for a pointer (hover, the keyboard's focus)
.c-gallery-tile__bar,
.c-gallery-tile__marks,
.c-gallery-tile__corner
  box-sizing: border-box
  display: flex
  flex: none
  align-items: center
  gap: $gap
  height: $chip-h
  padding: $pad
  +float-bar
  // after the glass: the controls' corner, not the bars' own `radius(lg)`
  +squircle(sm)
  +transition(background-color)

.c-gallery-tile__chrome_touch .c-gallery-tile__bar
  height: $chip-h-touch

// a status mark on a touch screen is small and plain: a 24 px glass square, no padding, nothing that looks pressable
.c-gallery-tile__chrome_touch .c-gallery-tile__marks
  height: $mark-touch
  padding: 0

.c-gallery-tile__chip_solid
  background: surface(raised)

// the actions chip takes the pointer back from the row: its buttons and its padding are its own
.c-gallery-tile__bar
  pointer-events: auto

// «Застосувати параметри»: a square of the chips' height at the top right, the bottom row's inset from the edges; it appears with the pointer
.c-gallery-tile__corner
  position: absolute
  top: $edge
  right: $edge
  width: $chip-h
  pointer-events: auto
  +animate(c-fade-in, fast)

// the marks stand at the right even where the actions chip is not there; where they do not fit beside «⋯» the chip goes whole
.c-gallery-tile__marks
  margin-left: auto
  pointer-events: none
  // a chip with no mark of its own stands only where the size under the pointer is shown
  display: var(--tile-marks, var(--tile-size, none))

.c-gallery-tile__marks_has
  display: var(--tile-marks, flex)

// the actions' buttons are one set that hides together; «⋯» takes their place (a touch screen's never hides)
.c-gallery-tile__items
  display: var(--tile-items, contents)

.c-gallery-tile__more
  display: var(--tile-more, none)

.c-gallery-tile__chrome_touch .c-gallery-tile__more
  display: flex

// the bar's buttons take the runner's `radius(xs)`, as in `c-segmented`; an off toggle is the grey outline, an on one the white filled icon with no plate of its own (`quiet`),
// and under the pointer a button lifts as everywhere. The button's own finger layer would cover its neighbours: none on the PC's chip, and a
// touch chip's layer is the tap size high and reaches only half the gap sideways, so two layers meet
.c-gallery-tile__bar :deep(.c-icon-button),
.c-gallery-tile__corner :deep(.c-icon-button)
  width: $btn
  height: $btn
  flex: none
  border-radius: radius(xs)

.c-gallery-tile__bar :deep(.c-icon-button)::after,
.c-gallery-tile__corner :deep(.c-icon-button)::after
  content: none

.c-gallery-tile__bar_touch :deep(.c-icon-button)
  width: $btn-touch
  height: $btn-touch
  +touch-layer($btn-touch, both, $gap)

// the action's root only groups its buttons: they are items of the bar
.c-gallery-tile__actions
  display: contents

// the comment button is drawn like a toggle: the outline in the resting grey, the filled bubble in white while the frame has one
.c-gallery-tile__bar :deep(.c-gallery-tile__comment_set)
  +tone(1, icon)

// a mark: one icon in the button's square, in the resting grey. It takes the pointer, for its tooltip; a click still reaches the tile
.c-gallery-tile__mark
  display: flex
  flex: none
  align-items: center
  justify-content: center
  width: $btn
  height: $btn
  color: icon-ink(2)
  pointer-events: auto

.c-gallery-tile__chrome_touch .c-gallery-tile__mark
  width: $mark-touch
  height: $mark-touch

// the versions: the icon in its square and the count in half of one more; a cutout with its size: the icon in its square, then the text at its
// own width (two or four characters of tabular figures, the fit's number)
.c-gallery-tile__versions,
.c-gallery-tile__cutout_2,
.c-gallery-tile__cutout_4
  justify-content: flex-start
  padding-left: $versions-pad

.c-gallery-tile__chrome_touch .c-gallery-tile__versions,
.c-gallery-tile__chrome_touch .c-gallery-tile__cutout_2,
.c-gallery-tile__chrome_touch .c-gallery-tile__cutout_4
  padding-left: $versions-pad-touch

.c-gallery-tile__versions
  width: $versions-w

.c-gallery-tile__cutout_2
  width: $cutout-w-2

.c-gallery-tile__cutout_4
  width: $cutout-w-4

.c-gallery-tile__chrome_touch .c-gallery-tile__versions
  width: $versions-w-touch

.c-gallery-tile__chrome_touch .c-gallery-tile__cutout_2
  width: $cutout-w-2-touch

.c-gallery-tile__chrome_touch .c-gallery-tile__cutout_4
  width: $cutout-w-4-touch

.c-gallery-tile__count
  flex: 1
  +text(small-value, 2)
  text-align: center

// a version just came to the card: the mark breathes a few times (opacity only; reduced motion keeps the end state)
.c-gallery-tile__versions_pulse
  +animate(c-icon-pulse, pulse, 3)

// the vision model is reading this frame: the mark breathes (its tone alone stays under reduced motion)
.c-gallery-tile__mark_busy
  +animate(c-icon-pulse, pulse, infinite)

// the size under the pointer, before the marks: shown by the fit where the row has room, in the type and tone of the vote filter's counts
.c-gallery-tile__size
  display: var(--tile-size, none)
  align-items: center
  padding: 0 $size-pad
  white-space: nowrap
  +text(label)
  +tone(2, icon)
  font-variant-numeric: tabular-nums
</style>
