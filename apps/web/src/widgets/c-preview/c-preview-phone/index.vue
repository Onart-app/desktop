<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { canHoldTransparency, hasParams, VERSION_WORDS } from '../../../entities/frame/index.ts';
import {
  formatPercent,
  frameFileUrl,
  shortcutKeys,
  useLongPress,
} from '../../../shared/lib/index.ts';
import {
  CIconButton,
  CImageChecker,
  CImagePicture,
  CMoreMenu,
  toolRoute,
  useTouchStage,
  useZoom,
} from '../../../shared/ui/index.ts';
import CPreviewDetail from '../c-preview-detail/index.vue';
import CPreviewTitle from '../c-preview-title/index.vue';
import { barButton, barSlots, splitBar } from '../preview-bar.ts';
import { useSheetDrag, useSwipe } from '../use-swipe.ts';

import type { FrameActionId } from '../../../features/frame-actions/index.ts';
import type { MenuEntry, Size, ToolPhase } from '../../../shared/ui/index.ts';
import type { InfoNames } from '../../../entities/frame/index.ts';
import type { DetailListeners } from '../c-preview-detail/index.vue';
import type { SwipeCommit } from '../use-swipe.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * The preview on a phone: the picture full bleed, thin chrome always on screen, the info
 * in a bottom sheet. Rows: a 48 px strip (× · title | counter · «Інформація»), the stage, the bar of
 * 44 px hit areas. The bar and its «⋯» are made from `entries`, the viewer's one list of rows (`previewMenuEntries`, the
 * trash view's for a frame in the trash): `splitBar` puts into the bar as many of the frequent actions as the bar's width
 * holds (the votes and the trash last to leave) and every other row, in the desktop viewer's order, into «⋯» at its end
 *. The strip's left
 * button is «Назад» (a back arrow) along the references' trail and ✗ «Закрити» otherwise (`leave`): a control shows what a press does.
 * The stage holds a track of three slides (previous, current, next) that follows a finger 1:1: left
 * steps to the next frame, right to the previous one, a rubber band where there is none; down pulls
 * the picture and fades the chrome until it closes; up pulls the info sheet. A long press asks for the
 * frame menu (`menu`). The zoom is the desktop's (`use-zoom.ts` over `zoom.ts`): a pinch zooms the picture
 * and drags it with the fingers' midpoint, a double tap zooms in at the tapped point (100 % of device pixels, else
 * 200%) or back to fit, and one finger pans a zoomed picture; the zoomed picture is the original file over the 1600 px
 * preview, drawn at the frame's own size and moved by `translate` and `scale`, so its proportions never change. The
 * swipes are off while it is zoomed, and a pinch that ends near fit lands on fit. A second finger or `pointercancel`
 * springs a swipe back. The component only draws and reports: the parent owns the route, the frame and what the
 * buttons do.
 *
 * Over the picture float the viewer's one bar, at the bottom centre (the card's versions, shown and hidden by the strip's history switch;
 * in the area mode the tools, always), and «Правити ділянку» at the top-right under the strip (the `edit` slot, a 48 px target): they take
 * no room, so the picture never moves; in the area mode the `title` slot names the mode at the picture's top centre. In the area mode the bar's actions rest and the tip's size stands over them full width.
 */
const props = withDefaults(
  defineProps<{
    /** What the info of the sheet reports, handed on as it is; the title's copy goes the same way. */
    detailOn: DetailListeners;
    frameId: FrameId;
    previousId: FrameId | undefined;
    nextId: FrameId | undefined;
    counter: string;
    title: string;
    /** The open frame, once loaded; the sheet is empty until then. */
    frame: Frame | undefined;
    /** The line that names the frame's project, when the viewer was opened from «Обране» or a collection (`projectLine`): under the sheet's title, in the secondary tone. */
    project?: string | undefined;
    names: InfoNames;
    /** The viewer's rows for the open frame (`previewMenuEntries` on the phone): the bar's buttons and «⋯» come from them. */
    entries: readonly MenuEntry[];
    /** The frame could not be loaded: the sheet offers «Повторити». */
    failed: boolean;
    /** The info sheet is open (the route's `info`). */
    info: boolean;
    /** How many live versions the open card has: from two on the strip's switch with the count is drawn. */
    versions?: number;
    /**
     * The stage shows a version still being drawn instead of the frame: its live picture (null until the engine offers a preview) at its own size
     * (the frame's while unknown); null or absent: the frame.
     */
    making?: { picture: string | null; size: Size | undefined } | null;
    /** The open frame is in the trash: no comment field in the sheet. */
    trash?: boolean;
    /** The area mode is on: one finger paints (the `tool` event), two pinch and pan; the swipes, the long press and the versions rest, the `tools` slot takes the floating bar and the `size` slot the bottom row. */
    area?: boolean;
    /** The picture is fitted with a wide margin round it, where the crop tool draws past its edges. */
    room?: boolean;
    /** The area mode's hand is in force: one finger pans a zoomed picture and paints nothing (the rest of the mode stands). */
    hand?: boolean;
    /** What the strip's leave control does: `back` returns to the frame a reference was opened from, `close` leaves the viewer (✗ «Закрити»). */
    leave?: 'back' | 'close';
  }>(),
  { making: null, trash: false, versions: 0, area: false, room: false, hand: false, leave: 'back' },
);
const emit = defineEmits<{
  close: [];
  /** A swipe committed: show the neighbour. */
  step: [direction: 'previous' | 'next'];
  'update:info': [open: boolean];
  /** A long press (or a right click): the frame menu, at this point. */
  menu: [point: { x: number; y: number }];
  /** A button of the bar or a row of «⋯» was picked. */
  action: [id: FrameActionId];
  applyParams: [];
  copyParams: [];
  /** The pointer, for the owner of the area tool: a press it owns, a hover, a leave, or a press a pinch took over (`ToolPhase`). */
  tool: [phase: ToolPhase, event: PointerEvent];
}>();

const stage = ref<HTMLElement | null>(null);
const track = ref<HTMLElement | null>(null);
const sheet = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const bodyAtTop = ref(true);
/** The floating versions bar is on (the switch in the strip above the picture turns it off). */
const versionsOpen = ref(true);

const imageSrc = (id: FrameId): string => frameFileUrl(id, { w: 1600 });

// the zoom: the stage is the view (it has no padding and no buttons floating over it)
const image = computed<Size | undefined>(() => {
  if (props.frame === undefined) {
    return props.making?.size;
  }
  return props.making?.size ?? { width: props.frame.width, height: props.frame.height };
});
/** What the stage's one picture is: the version in the making's live picture (empty until it comes), else the frame's file. */
const stageSrc = computed(() =>
  props.making === null ? frameFileUrl(props.frameId) : (props.making.picture ?? ''),
);
const toolOwns = (): boolean => props.area && !props.hand;
const zoom = useZoom(stage, ref([]), image, { tool: computed(toolOwns) });
// the area mode's tool: one finger (or the left button) is the owner's, the pinch and the pan of two fingers stay the zoom's
const route = toolRoute({
  view: stage,
  zoom,
  on: toolOwns,
  tell: (phase, event) => {
    emit('tool', phase, event);
  },
});
/** The zoomed picture is on (zoomed, or two fingers are zooming it); at fit the three slides are. */
const zoomView = computed(() => zoom.zoomed.value || zoom.touch.pinching.value);
const fitted = computed(() => !zoomView.value);
/** The frame can hold transparency: its box lies on the checkerboard, nailed to the screen as on the desktop. */
const checker = computed(
  () => props.making === null && props.frame !== undefined && canHoldTransparency(props.frame),
);

// the bar: its row is measured (the bar's padding is outside it), «⋯» takes what the row has no slot for
const barRow = ref<HTMLElement | null>(null);
const barWidth = ref(0);
const slotWidth = ref(0);
let barObserver: ResizeObserver | undefined;

// the slot is read off the first one drawn (the stylesheet's touch target), never restated here
function measureBar(): void {
  barWidth.value = barRow.value?.clientWidth ?? 0;
  slotWidth.value =
    barRow.value?.querySelector<HTMLElement>('.c-preview-phone__slot')?.offsetWidth ?? 0;
}

onMounted(() => {
  measureBar();
  if (typeof ResizeObserver !== 'undefined' && barRow.value !== null) {
    barObserver = new ResizeObserver(measureBar);
    barObserver.observe(barRow.value);
  }
});
onBeforeUnmount(() => {
  barObserver?.disconnect();
});

const split = computed(() => splitBar(props.entries, barSlots(barWidth.value, slotWidth.value)));
function onMore(value: string): void {
  // `entries` hold frame actions only: the parent checks the id again
  emit('action', value as FrameActionId);
}

// gestures -------------------------------------------------------------------------------------

/** A commit's duration as the stylesheet sets it (`0s` under reduced motion), in ms. */
function commitMs(): number {
  const first = (track.value ? getComputedStyle(track.value).transitionDuration : '').split(',')[0];
  const value = Number.parseFloat(first ?? '');
  if (Number.isNaN(value)) {
    return 0;
  }
  return first?.trim().endsWith('ms') === true ? value : value * 1000;
}

function onCommit(what: SwipeCommit): void {
  if (what === 'next' || what === 'previous') {
    emit('step', what);
  } else if (what === 'close') {
    emit('close');
  } else {
    emit('update:info', true);
  }
}

const swipe = useSwipe({
  enabled: () => fitted.value && !props.info && !props.area,
  measure: () => {
    const rect = stage.value?.getBoundingClientRect();
    return {
      width: rect?.width ?? 0,
      height: rect?.height ?? 0,
      sheet: sheet.value?.offsetHeight ?? 0,
      hasPrevious: props.previousId !== undefined,
      hasNext: props.nextId !== undefined,
    };
  },
  commitMs,
  onCommit,
});

const drag = useSheetDrag({
  height: () => sheet.value?.offsetHeight ?? 0,
  atTop: () => bodyAtTop.value,
  onClose: () => {
    emit('update:info', false);
  },
});

const press = useLongPress((point) => {
  swipe.cancel();
  emit('menu', point);
});

// the pinch, the one-finger pan, the double tap and the mouse of a narrow window: `use-touch-stage.ts`, shared with the
// model card's viewer; the swipe and the long press are this form's own, around it
const touchStage = useTouchStage(zoom);

// in the area mode a finger paints: the swipe between frames and the long press rest, the zoom's pinch and pan and the tool take the stage
function onDown(event: PointerEvent): void {
  if (!props.area) {
    press.start(event);
    swipe.down(event);
  }
  touchStage.down(event);
  route.down(event);
  if (zoom.touch.pinching.value) {
    // two fingers zoom: no long press
    press.end();
  }
}

function onMove(event: PointerEvent): void {
  if (!props.area) {
    press.move(event);
    swipe.move(event);
  }
  touchStage.move(event);
  route.move(event);
}

function onUp(event: PointerEvent): void {
  press.end();
  touchStage.up(event, () => !props.area && swipe.up(event) === 'tap');
}

function onCancel(event: PointerEvent): void {
  press.end();
  touchStage.cancel(event);
  swipe.cancelled(event);
}

function onContextMenu(event: MouseEvent): void {
  if (!props.area) {
    emit('menu', { x: event.clientX, y: event.clientY });
  }
}

function onBodyScroll(): void {
  bodyAtTop.value = (body.value?.scrollTop ?? 0) <= 0;
}

// the new frame is drawn: the track goes back to the middle at once, with no transition; a zoom carries over to a
// neighbour of the same size (a key on a keyboard), else it fits
watch(
  () => props.frameId,
  () => {
    swipe.reset();
    zoom.step();
  },
);
// the sheet closes (a tap on the scrim, Back, a drag): the body starts from its top again
watch(
  () => props.info,
  (open) => {
    if (!open) {
      drag.cancel();
      bodyAtTop.value = true;
      if (body.value) {
        body.value.scrollTop = 0;
      }
    }
  },
);

// what the stylesheet reads, as custom properties (the template passes them as `:style` objects)
const fade = computed(() => String(swipe.state.fade));
const shift = computed(() => `${String(props.info ? drag.state.y : swipe.state.sheet)}px`);
const trackX = computed(() => `${String(swipe.state.x)}px`);
const trackY = computed(() => `${String(swipe.state.y)}px`);
const phase = computed(() => (drag.state.dragging ? 'drag' : swipe.state.phase));
/** The counter: the place in the row while fitted, the zoom alone once it is on (swipes are off then, so the place tells nothing); it takes its real width. */
const counterText = computed(() =>
  fitted.value ? props.counter : formatPercent(zoom.percent.value),
);

defineExpose({
  /** A wheel event over the stage (a mouse in a narrow window): Ctrl zooms at the cursor, the wheel pans. */
  wheel: (event: WheelEvent) => {
    zoom.onWheel(event, true);
  },
});
</script>

<template>
  <div
    class="c-preview-phone"
    :class="`c-preview-phone_${phase}`"
    :style="{ '--chrome-fade': fade, '--sheet-shift': shift }"
    data-testid="preview-phone"
  >
    <header class="c-preview-phone__top" data-testid="preview-strip">
      <div class="c-preview-phone__slot" @click="emit('close')">
        <c-icon-button
          :icon="leave === 'close' ? 'close' : 'back'"
          :label="leave === 'close' ? t().close : t().back"
          :kbd="shortcutKeys('preview.close')"
        />
      </div>
      <c-preview-title
        class="c-preview-phone__title"
        :name="title"
        :copyable="frame !== undefined"
        @copy="detailOn.copy"
      />
      <span class="c-preview-phone__divider" aria-hidden="true" />
      <span
        class="c-preview-phone__count"
        :class="{ 'c-preview-phone__count_actual': !fitted }"
        data-testid="preview-count"
        >{{ counterText }}</span
      >
      <span class="c-preview-phone__spacer" />
      <div v-if="versions > 1" class="c-preview-phone__slot" @click="versionsOpen = !versionsOpen">
        <c-icon-button
          icon="versions"
          :label="VERSION_WORDS.history"
          :pressed="versionsOpen"
          data-testid="preview-versions"
        >
          <span class="c-preview-phone__versions" data-testid="preview-versions-count">{{
            versions
          }}</span>
        </c-icon-button>
      </div>
      <div class="c-preview-phone__slot" @click="emit('update:info', true)">
        <c-icon-button icon="info" :label="t().info" :pressed="info" />
      </div>
    </header>

    <!-- the middle row: the stage, and over it «Правити ділянку» and the floating bar. One grid item, so the stage is never pushed out of its row by the floats -->
    <div class="c-preview-phone__view">
      <div
        ref="stage"
        class="c-preview-phone__stage"
        :class="{ 'c-preview-phone__stage_room': room }"
        data-testid="preview-stage"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onCancel"
        @pointerleave="route.leave"
        @dblclick="touchStage.dblclick"
        @contextmenu.prevent="onContextMenu"
      >
        <!-- the checkerboard of a frame that can hold transparency, under the slides and the zoomed picture: the zoom and the pan never move it, a swipe carries it with its frame -->
        <div
          v-if="checker"
          class="c-preview-phone__checker"
          :style="{ '--swipe-x': trackX, '--swipe-y': trackY }"
          data-testid="preview-checker"
        >
          <c-image-checker class="c-preview-phone__checker-layer" :zoom="zoom" :size="image" />
        </div>
        <div
          v-show="fitted && !area"
          ref="track"
          class="c-preview-phone__track"
          :style="{ '--swipe-x': trackX, '--swipe-y': trackY }"
          data-testid="preview-track"
        >
          <div class="c-preview-phone__slide" aria-hidden="true">
            <img
              v-if="previousId !== undefined"
              class="c-preview-phone__image"
              :src="imageSrc(previousId)"
              alt=""
              draggable="false"
              data-testid="preview-previous"
            />
          </div>
          <div class="c-preview-phone__slide">
            <img
              v-if="making === null || making.picture !== null"
              class="c-preview-phone__image"
              :src="making === null ? imageSrc(frameId) : (making.picture ?? undefined)"
              :alt="t().frame"
              decoding="async"
              draggable="false"
              data-testid="preview-image"
            />
          </div>
          <div class="c-preview-phone__slide" aria-hidden="true">
            <img
              v-if="nextId !== undefined"
              class="c-preview-phone__image"
              :src="imageSrc(nextId)"
              alt=""
              draggable="false"
              data-testid="preview-next"
            />
          </div>
        </div>
        <c-image-picture
          class="c-preview-phone__picture"
          :item-key="frameId"
          :size="image"
          :src="stageSrc"
          :stand-in="making === null ? imageSrc(frameId) : undefined"
          :zoom="zoom"
          :shown="(zoomView || area) && (making === null || making.picture !== null)"
        >
          <!-- the owner's layer in the picture's own pixels (the area mode's mask); it moves and scales with the picture -->
          <slot name="overlay" :scale="zoom.zoom.value.scale" :to-image="route.toImage" />
        </c-image-picture>
      </div>

      <!-- «Правити ділянку», at the picture's top-right under the strip -->
      <div v-if="$slots.edit" class="c-preview-phone__edit">
        <slot name="edit" />
      </div>

      <!-- the name of the open mode (the area mode's), at the picture's top centre -->
      <div v-if="area && $slots.title" class="c-preview-phone__mode">
        <slot name="title" />
      </div>

      <!-- the viewer's one floating bar over the picture's foot: the area mode's tools, else the card's versions while the strip's switch is on; it draws nothing (and takes no box) when the owner has nothing in it -->
      <div v-if="area || versionsOpen" class="c-preview-phone__float" data-testid="preview-float">
        <slot v-if="area" name="tools" />
        <slot v-else name="history" />
      </div>
    </div>

    <!-- the action row; in the area mode its actions rest (hidden, so its height and its measured width hold) and the tip's size stands over them -->
    <footer class="c-preview-phone__bar" data-testid="preview-bar">
      <div v-if="area" class="c-preview-phone__size">
        <slot name="size" />
      </div>
      <div
        ref="barRow"
        class="c-preview-phone__row"
        :class="{ 'c-preview-phone__row_resting': area }"
        :inert="area"
      >
        <div v-for="item in split.lead" :key="item.value" class="c-preview-phone__slot">
          <c-icon-button
            v-bind="barButton(item)"
            :label="item.label"
            :danger="item.danger === true"
            @click="emit('action', item.value)"
          />
        </div>
        <span class="c-preview-phone__spacer" />
        <div v-for="item in split.end" :key="item.value" class="c-preview-phone__slot">
          <c-icon-button
            v-bind="barButton(item)"
            :label="item.label"
            :danger="item.danger === true"
            @click="emit('action', item.value)"
          />
        </div>
        <div v-if="split.more.length > 0" class="c-preview-phone__slot">
          <c-more-menu :entries="split.more" testid="preview-more" by-touch @pick="onMore" />
        </div>
      </div>
    </footer>

    <div
      class="c-preview-phone__scrim"
      :class="{ 'c-preview-phone__scrim_shown': info }"
      data-testid="preview-scrim"
      @click="emit('update:info', false)"
    />
    <section
      ref="sheet"
      class="c-preview-phone__sheet"
      :class="{ 'c-preview-phone__sheet_open': info }"
      :aria-label="t().info"
      :aria-hidden="!info"
      :inert="!info"
      data-testid="preview-sheet"
      @pointermove="drag.move"
      @pointerup="drag.up"
      @pointercancel="drag.cancel"
    >
      <header
        class="c-preview-phone__head"
        data-testid="preview-sheet-head"
        @pointerdown="drag.down($event, 'head')"
      >
        <div class="c-preview-phone__who">
          <h3 class="c-preview-phone__sheet-title">{{ title }}</h3>
          <p
            v-if="project !== undefined"
            class="c-preview-phone__project"
            data-testid="preview-project"
          >
            {{ project }}
          </p>
        </div>
        <div v-if="frame !== undefined && hasParams(frame)" class="c-preview-phone__tools">
          <div class="c-preview-phone__slot">
            <c-icon-button
              icon="copy"
              :label="t().copyParams"
              data-testid="preview-copy-params"
              @click="emit('copyParams')"
            />
          </div>
          <div class="c-preview-phone__slot">
            <c-icon-button
              icon="params-apply"
              :label="t().applyParams"
              @click="emit('applyParams')"
            />
          </div>
        </div>
      </header>
      <div
        ref="body"
        class="c-preview-phone__body"
        :class="{ 'c-preview-phone__body_top': bodyAtTop }"
        data-testid="preview-sheet-body"
        @pointerdown="drag.down($event, 'body')"
        @scroll.passive="onBodyScroll"
      >
        <c-preview-detail
          :frame="frame"
          :names="names"
          :trash="trash"
          :failed="failed"
          v-on="detailOn"
        />
      </div>
    </section>
  </div>
</template>

<style lang="sass" scoped>
// rows: the strip, the stage, the bar. The sheet and its scrim are fixed over the whole screen. The one column is
// `minmax(0, 1fr)`: an implicit `auto` column would grow to the bar's width and push the strip off a 390 px screen.
.c-preview-phone
  display: grid
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: size(topbar) minmax(0, 1fr) auto
  position: relative
  width: 100%
  height: 100%
  min-height: 0
  +surface(gallery)

// the thin chrome: bar surface, a hairline towards the picture; it fades while the picture is pulled down
.c-preview-phone__top,
.c-preview-phone__bar
  +surface(bar)

.c-preview-phone__top,
.c-preview-phone__bar,
.c-preview-phone__edit,
.c-preview-phone__float
  opacity: calc(1 - var(--chrome-fade, 0))
  +glide(opacity, slow)

.c-preview-phone_drag .c-preview-phone__top,
.c-preview-phone_drag .c-preview-phone__bar,
.c-preview-phone_drag .c-preview-phone__edit,
.c-preview-phone_drag .c-preview-phone__float,
.c-preview-phone_rest .c-preview-phone__top,
.c-preview-phone_rest .c-preview-phone__bar,
.c-preview-phone_rest .c-preview-phone__edit,
.c-preview-phone_rest .c-preview-phone__float
  transition: none

.c-preview-phone_commit .c-preview-phone__top,
.c-preview-phone_commit .c-preview-phone__bar,
.c-preview-phone_commit .c-preview-phone__edit,
.c-preview-phone_commit .c-preview-phone__float
  +glide(opacity)

.c-preview-phone__top
  +row
  display: flex
  gap: space(2)
  padding: 0 space(1)
  +hairline(bottom)

.c-preview-phone__title
  flex: 0 1 auto
  min-width: 0
  +text(title)
  +truncate

.c-preview-phone__spacer
  flex: 1

.c-preview-phone__divider
  +divider-vertical

.c-preview-phone__count
  flex: none
  +text(hint)
  font-variant-numeric: tabular-nums

// the original size is on: swipes are off, and the counter says why
.c-preview-phone__count_actual
  +tone(1)

// a 48 px hit area around a 32 px button: the whole slot is the target
.c-preview-phone__slot
  display: flex
  flex: none
  align-items: center
  justify-content: center
  width: size(touch-target)
  height: size(touch-target)

// the middle row of the screen: the one grid item between the strip and the bar; the stage fills it, the edit button and the floating bar stand over it
.c-preview-phone__view
  position: relative
  min-height: 0

// the stage: the picture contained edge to edge, no padding, radius or shadow; the finger is ours, zoomed or not
// (the browser's own pan and pinch would move the page, not the picture)
.c-preview-phone__stage
  position: absolute
  inset: 0
  overflow: hidden
  background: surface(gallery)
  touch-action: none
  user-select: none
  -webkit-touch-callout: none

// the crop tool draws past the picture's edges: the fit leaves room round it
.c-preview-phone__stage_room
  +zoom-room(space(8), space(10))

// the three slides side by side; the middle one is current. -100% is one stage width.
.c-preview-phone__track
  display: flex
  height: 100%
  transform: translate3d(calc(-100% + var(--swipe-x, 0px)), var(--swipe-y, 0px), 0)
  will-change: transform

// the checkerboard's layer is the stage's size and follows a swipe like the track; the board inside it is placed by the zoom
.c-preview-phone__checker
  position: absolute
  inset: 0
  pointer-events: none
  transform: translate3d(var(--swipe-x, 0px), var(--swipe-y, 0px), 0)

.c-preview-phone__checker-layer
  position: absolute

.c-preview-phone_spring .c-preview-phone__track,
.c-preview-phone_spring .c-preview-phone__checker
  +glide(transform, slow)

.c-preview-phone_commit .c-preview-phone__track,
.c-preview-phone_commit .c-preview-phone__checker
  +glide(transform)

.c-preview-phone__slide
  flex: 0 0 100%
  min-width: 0
  height: 100%

.c-preview-phone__image
  display: block
  width: 100%
  height: 100%
  object-fit: contain
  pointer-events: none
  user-select: none
  -webkit-touch-callout: none

// the zoomed picture's box stands at the stage's top-left, the origin of its transform; the stage reads the pointer
.c-preview-phone__picture
  position: absolute
  top: 0
  left: 0
  pointer-events: none

// «Правити ділянку» floats at the picture's top-right (the view's corner): a `size(touch-target)` box clear of the strip's hairline,
// the 32 px button in its middle; the button's own touch layer (`+touch-layer`) reaches the box's edge and no further
.c-preview-phone__edit
  position: absolute
  top: 0
  // the strip's inset, so the icon stands in the strip's column of buttons («Інформація» above it)
  right: space(1)
  z-index: 1
  display: flex
  align-items: center
  justify-content: center
  // the crop tool's button stands left of «Правити ділянку»: the box is as wide as its buttons
  min-width: size(touch-target)
  height: size(touch-target)

// the open mode's name on the view's axis, level with the corner button's middle (clear of it at either side)
.c-preview-phone__mode
  position: absolute
  top: 0
  left: 50%
  z-index: 1
  display: flex
  align-items: center
  height: size(touch-target)
  transform: translateX(-50%)
  pointer-events: none

// the viewer's one floating bar (`+viewer-bar`): bottom centre of the view, `space(4)` up, over the picture's foot, at most the view less the air at both sides
.c-preview-phone__float
  bottom: space(4)
  z-index: 1
  +viewer-bar(space(8))

// the action row rests in the area mode: kept (hidden), so the footer holds its height and the picture does not move; the tip's size stands over it
.c-preview-phone__row_resting
  visibility: hidden

.c-preview-phone__size
  grid-area: 1 / 1
  display: grid
  align-content: center
  min-height: size(touch-target)
  padding: 0 space(4)

// the count on the switch's corner, over the stack icon
.c-preview-phone__versions
  position: absolute
  right: 0
  bottom: 0
  +text(label, 1)
  font-variant-numeric: tabular-nums
  pointer-events: none

.c-preview-phone__bar
  display: grid
  // one `minmax(0, 1fr)` column: an implicit `auto` one takes the row's content width, so the row measures itself, nothing folds
  // into «⋯» and the size slider runs past the screen
  grid-template-columns: minmax(0, 1fr)
  padding: 0 space(1) safe-bottom(0px)
  +hairline(top)

// the measured row: the leading buttons from the left, then the votes, the trash and «⋯» at the right edge
.c-preview-phone__row
  grid-area: 1 / 1
  display: flex
  align-items: center

// the info sheet over a scrim; closed it waits below the screen, and a finger moves it with --sheet-shift
.c-preview-phone__scrim
  +sheet-scrim
  opacity: 0
  pointer-events: none
  +glide(opacity)

.c-preview-phone__scrim_shown
  opacity: 1
  pointer-events: auto

.c-preview-phone__sheet
  --sheet-base: 100%
  // the references' rings cut their edges in the sheet's own surface
  --stack-ring: #{surface(raised)}
  position: fixed
  z-index: z(menu)
  display: flex
  flex-direction: column
  +menu-surface
  +sheet
  +sheet-handle
  transform: translate3d(0, calc(var(--sheet-base) + var(--sheet-shift, 0px)), 0)
  +glide(transform)

.c-preview-phone__sheet_open
  --sheet-base: 0%

.c-preview-phone_drag .c-preview-phone__sheet,
.c-preview-phone_drag .c-preview-phone__scrim
  transition: none

.c-preview-phone_spring .c-preview-phone__sheet
  +glide(transform, slow)

.c-preview-phone__head
  display: flex
  flex: none
  align-items: center
  justify-content: space-between
  gap: space(2)
  height: size(topbar)
  // the copy glyph (centred in its 48 px slot) lines up with the body's icons (space(4) minus the slot's 8 px)
  padding: 0 space(2) 0 space(4)
  touch-action: none
  +hairline(bottom)

// the sheet head's trailing icons: one group, so «justify-content: space-between» keeps the title left and them right
.c-preview-phone__tools
  display: flex
  flex: none

// the sheet's title, and under it the project's line where the frame comes from another project
.c-preview-phone__who
  flex: 1
  min-width: 0

.c-preview-phone__sheet-title
  margin: 0
  +text(title)
  +truncate

.c-preview-phone__project
  margin: 0
  +text(label, 2)
  +truncate

// the body scrolls; at its top a pull down is the sheet's (the browser may still take an upward pan)
.c-preview-phone__body
  flex: 1
  min-height: 0
  padding-block: space(3)
  padding-left: space(4)
  +scroll-gutter(space(4))
  overflow-y: auto
  overscroll-behavior: contain
  touch-action: pan-y
  +custom-scroll

.c-preview-phone__body_top
  touch-action: pan-up

// the toast clears the bar: the bar's hit area, the home indicator and a gap …
:global(:root:has(.c-preview-phone))
  --toast-offset: calc(#{size(touch-target)} + #{safe-bottom(0px)} + #{space(3)})

// … and, while the floating bar shows, stands above it by the gallery's gap: the bar is `space(4)` over the action row, the host `space(3)` (the
// view is the screen's width, so the bar's axis is the window's)
:global(:root:has(.c-preview-phone__float:not(:empty)))
  --toast-lift: calc(#{toast-lift(space(4), 0px, space(3))} + var(--viewer-bar-h))

// the bar's height (`--viewer-bar-h`, the viewer's): around the area tools it hugs a finger's row
:global(:root:has(.c-preview-phone):has(.c-preview-area-tools))
  --viewer-bar-h: #{area-bar-h(size(touch-target))}
</style>
