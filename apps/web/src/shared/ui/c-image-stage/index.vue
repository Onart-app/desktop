<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { formatPercent, fractionPercent, shortcutKeys, splitKeys } from '../../lib/index.ts';
import type { Keycaps } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CImageChecker from '../c-image-checker/index.vue';
import CImagePicture from '../c-image-picture/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import CSegmented from '../c-segmented/index.vue';
import CMoreMenu from '../c-more-menu/index.vue';
import { compareOptions, containBox, isCompareMode, SPLIT_START, splitIn } from './compare.ts';
import { toolRoute } from './tool-route.ts';
import { useCompare } from './use-compare.ts';
import { useItemZoom } from './use-item-zoom.ts';
import { useTouchStage } from './use-touch-stage.ts';

import type { MenuItem } from '../c-menu/menu-model.ts';
import type { CompareMode } from './compare.ts';
import type { ToolPhase } from './tool-route.ts';
import type { Size } from './zoom.ts';

/** The words of a stage's chevrons and picture: the gallery's frame by default, a model card's picture by its viewer. */
export interface StageLabels {
  /** The left chevron's name. */
  previous: string;
  /** The right chevron's name. */
  next: string;
  /** The picture's `alt`. */
  alt: string;
}

/** The second frame of a comparison: the first is the stage's own picture, whose size is the common box. */
interface StageAgainst {
  /** Names the frame, as `itemKey` does. */
  key: string;
  src: string;
  standIn?: string | undefined;
  /** The frame's pixel size, or `undefined` while it is not known (the picture is then fitted to the first one's shape anyway). */
  size?: Size | undefined;
  /** The frame can hold transparency: its picture lies on the checkerboard. */
  checker?: boolean;
}

/**
 * `<c-image-stage :item-key :src :stand-in :size :counter :has-previous :has-next @step @close />` — the viewer's
 * stage (in `shared/ui` so the gallery's preview and the model card's light viewer draw
 * the same one): the picture in a view that zooms and pans, the chevrons, and under it the footer strip with the
 * counter, the live level and «Вписати | 100%» between a − and a + (they step like the + / − keys and
 * rest at fit and at 1600%). The picture is `src`, drawn at `size` (its pixel width and height; `undefined` until
 * known, then nothing is drawn) and moved with `translate` and `scale`; until `src` has loaded and decoded, `standIn`
 * (the gallery's `?w=768` preview, a card tile's `currentSrc`) shows in the same box (it may arrive after the
 * original, which then simply replaces it). `itemKey` names the item shown: a new key carries the zoom over to a
 * same-sized neighbour, else fits. `provisional` says `size` is only the stand-in's (the original has not told its
 * own yet): the zoom is held at fit (`useZoom`'s `locked`: − , + and «100%» disabled, no wheel, drag, double click),
 * and when it goes false the picture is fitted again to the real size, with no jump since the aspect is the same.
 * `empty` (nothing to show) draws no level, − , scale or + — only the counter, the note and the view switch. The zoom, its limits and its gestures are `use-zoom.ts`; the keys and the wheel are read by the owner (`wheel`,
 * `command`, `hold`, `release`), the pointer by the view. «Назад» (or, with `leave` `close`, ✗ «Закрити») floats over the stage at the top-left in the
 * normal view. The footer holds
 * the counter (and a `note`, a tertiary word on a failure) and the live level at the left and «Вписати | 100%» ·
 * − · + at the right, then the view switch («На всю область» / «Звичайний вигляд»; `full` is on when the preview
 * hides its side panel) — only while `full` is given: the light viewer leaves it `undefined`, has no switch
 * and floats nothing but «Назад». In the normal view the footer is a 60 px strip under the picture; in `full` it is no
 * strip: the view takes the whole height and, where the group stays (see `keepBar`), it floats over it at the bottom right. The view pads the picture the same in both
 * views; only a picture whose fitted box would reach into «Назад» is fitted again clear of it (`useZoom`'s `corners`). The `corner` slot (scoped `{ scrim }`) floats one owner control at the top-right. `moving` and `animated` set `will-change` and the
 * transition, so a picture at rest is crisp. The `overlay` slot (scoped `{ scale, toImage }`) lays the owner's layer in the picture's own
 * box, in the frame's pixels, so it zooms and pans with the picture (it takes no pointer: the view does). `tool` hands the left button
 * of a mouse and a single finger to the owner: no pan, no double-click zoom, a crosshair; the middle button, Space-drag, the wheel and
 * two fingers still pan and zoom. The owner hears `tool` with a phase (`ToolPhase`) and the pointer event, and reads where it landed
 * in the frame with `toImage(event)` (the slot's, or the exposed one). The root carries `data-zoom-stage` (the preview's wheel route finds the
 * stage by it). The `votes` slot (scoped `{ scrim }`, on while the footer floats over a zoomed picture) puts the owner's toggles at the
 * footer's left edge, before the counter (the preview's like and dislike); they go with the other extras in `full`,
 * and a narrow stage drops the level, then the counter, before it touches them. `against` turns it into the comparison: the
 * stage's picture is A and `against` is B, both fitted to A's box (B whole inside it, its picture and checkerboard in B's own box, `containBox`) and drawn with one zoom and one pan (a finger pinches and pans through `useTouchStage`).
 * «Шторка» (`mode`, the default) lays B over A behind a vertical border at `split` (0 to 1 of the picture's width) with a grip: a drag that starts
 * on the border moves it, a click elsewhere at fit puts it there (both say `split`), a drag on a zoomed picture pans. «Поруч» draws two panes,
 * side by side or stacked by the frames' and the stage's aspect (`paneAxis`), the second laid out as the first. The footer gains the switch
 * «Шторка | Поруч» (`mode`) and «Поміняти місцями» (`swap`), the counter is not drawn when it is empty, and the chevrons stay with
 * the owner's `hasPrevious` / `hasNext`. Every test id starts with `testid` (`preview-stage`, `preview-view`, `preview-back` … by default).
 *
 * The `bar` slot is the owner's one floating bar (the viewer's versions, or the area mode's tools): a glass box pinned at the bottom centre
 * of the view, `space(4)` above the footer strip, as wide as its content (at most the view less the chevrons' gutters), glass at rest and opaque
 * under the pointer. `reserve` keeps the foot of the view clear for it whether or not a bar is drawn (the fit leaves the bar's height under
 * the picture), so the picture never moves when a bar comes or goes. In «На всю область» the stage shows the picture alone: «Назад», the chevrons, the `corner`, the `votes`, the footer's readout, the zoom group
 * (the scale, − , + and the switch) and the `bar` are hidden and `inert` (`keepBar` keeps the bar and the zoom group at the bottom right, for the
 * area mode's tools); their keys stay with the owner. The `title` slot puts the owner's name of the open
 * mode at the top centre, on the stage's axis at the height of «Назад»; it takes no clicks and stays in «На всю область». `hand` is the owner's hand tool in force: the view wears the grab cursor.
 */
const props = withDefaults(
  defineProps<{
    /** Names the item shown; a new key is a new picture. */
    itemKey: string;
    /** The picture: the original. */
    src: string;
    /** Shown in the picture's box until `src` has decoded. */
    standIn?: string | undefined;
    /** The picture's pixel size, or `undefined` while it is not known (nothing is drawn then). */
    size: Size | undefined;
    /** `size` is the stand-in's: the zoom is held at fit until it is false. */
    provisional?: boolean;
    /** «2 / 5». */
    counter: string;
    hasPrevious: boolean;
    hasNext: boolean;
    /** The chevrons' and the picture's words; the gallery's frame by default. */
    labels?: StageLabels | undefined;
    /** «На всю область» is on: the side panel is hidden and the switch offers the way back. `undefined`: no switch. */
    full?: boolean | undefined;
    /** Why the view switch cannot work now (the tooltip's second line); it is then refused, not hidden. */
    fullReason?: string | undefined;
    /** A short word in the footer after the counter, in the tertiary tone (the viewer's «Оригінал недоступний»). */
    note?: string | undefined;
    /** There is no picture to show (it and its stand-in failed): the level, − , «Вписати | 100%» and + are not drawn. */
    empty?: boolean;
    /** The keys «Назад» names in its hint; `''` names none. The `preview.close` binding by default. */
    closeKbd?: Keycaps | undefined;
    /** The prefix of every test id. */
    testid?: string;
    /** The picture can hold transparency: it lies on the checkerboard (`c-image-checker`), nailed to the screen: it stays while the picture is zoomed or panned. */
    checker?: boolean;
    /** The second frame of a comparison; `undefined`: one picture. */
    against?: StageAgainst | undefined;
    /** How the two are compared. */
    mode?: CompareMode;
    /** Where the border stands in «Шторка», 0 (the left edge) to 1. */
    split?: number;
    /** The owner's tool is on: it has the left button and a single finger (the `tool` event); the picture is not panned by them. */
    tool?: boolean;
    /** The foot of the view is kept clear for the `bar` slot's box, drawn or not: the fit leaves its room under the picture. */
    reserve?: boolean;
    /** The picture is fitted with a wide margin round it, where the owner's tool draws past its edges (the crop tool's growing frame). */
    room?: boolean;
    /** The owner's hand is in force (`tool` is then off, so a drag pans a zoomed picture): the view wears the open hand, the closed one while a drag moves. */
    hand?: boolean;
    /** The `bar` slot's box stays in «На всю область» (the area mode's tools), floating at the bottom centre; the versions' bar goes with the rest. */
    keepBar?: boolean;
    /** What «Назад» does: `back` returns to where the user came from, `close` leaves the viewer (✗ «Закрити»). */
    leave?: 'back' | 'close';
  }>(),
  {
    standIn: undefined,
    provisional: false,
    labels: undefined,
    full: undefined,
    fullReason: undefined,
    note: undefined,
    empty: false,
    closeKbd: undefined,
    testid: 'preview',
    checker: false,
    against: undefined,
    mode: 'curtain',
    split: SPLIT_START,
    tool: false,
    reserve: false,
    room: false,
    hand: false,
    keepBar: false,
    leave: 'back',
  },
);
const emit = defineEmits<{
  /** A chevron asks for a neighbour. */
  step: [direction: 'previous' | 'next'];
  /** «Назад». */
  close: [];
  /** The view switch asks for the other view: `true` is «На всю область», `false` the normal one. */
  fullArea: [on: boolean];
  /** A right click on the picture: on A's, or on B's in a comparison (the frame it was opened on is A). */
  menu: [event: MouseEvent, side: 'a' | 'b'];
  /** The border moved (a drag, a click at fit). */
  split: [value: number];
  /** The footer's switch asks for the other mode. */
  mode: [value: CompareMode];
  /** «Поміняти місцями»: A and B exchange. */
  swap: [];
  /** The pointer, for the owner of the `tool`: a press it owns, a hover, a leave, or a press a pinch took over. */
  tool: [phase: ToolPhase, event: PointerEvent];
}>();

const words = computed<StageLabels>(
  () =>
    props.labels ?? {
      previous: w().web.shared.ui.imageStage.previousFrame,
      next: w().web.shared.ui.imageStage.nextFrame,
      alt: w().web.shared.ui.frame,
    },
);
const id = (name: string): string => `${props.testid}-${name}`;
/** The view switch is on (the stage knows which view it is in). */
const floating = computed(() => props.full === true);

const view = ref<HTMLElement | null>(null);
/** The second pane of «Поруч», laid out like `view`. */
const mirror = ref<HTMLElement | null>(null);
const panes = ref<HTMLElement | null>(null);
const comparing = computed(() => props.against !== undefined);
const curtain = computed(() => comparing.value && props.mode === 'curtain');
/** Where B lies in A's box (fitted whole inside it, centred): its picture and checkerboard take this box, not A's. */
const againstBox = computed(() =>
  props.size === undefined || props.against === undefined
    ? undefined
    : containBox(props.against.size, props.size),
);
/** The border in B's own box: B is cut there. */
const againstSplit = computed(() =>
  againstBox.value === undefined || props.size === undefined
    ? props.split
    : splitIn(againstBox.value, props.split, props.size),
);
const side = computed(() => comparing.value && props.mode === 'side');
/** Where the border stands, in whole percent of the picture's width: the boundary's accessible value. */
const splitPercent = computed(() => fractionPercent(props.split));
// the floating box: «Назад» in the normal view; a picture that would reach into it is fitted clear of it (the footer is a strip, so it
// is no box; «На всю область» hides every float)
const back = ref<HTMLElement | null>(null);
// «На всю область» shows the picture alone, so nothing floats over it and the picture is fitted at the plain padding; only the area mode,
// which keeps its bar there, keeps the zoom group at the bottom right too, and a picture that would reach into it is fitted clear of it
const group = ref<HTMLElement | null>(null);
/** The zoom group is hidden (and `inert`): «На всю область» with no mode that lends it to its tools. */
const hidesGroup = computed(() => floating.value && !props.keepBar);
const corners = computed(() => {
  if (!floating.value) {
    return [back.value];
  }
  return hidesGroup.value ? [] : [group.value];
});
const zoom = useItemZoom(
  view,
  corners,
  computed(() => props.size),
  {
    key: () => props.itemKey,
    provisional: computed(() => props.provisional),
    mirror,
    tool: computed(() => props.tool),
  },
);
const compare = useCompare({
  panes,
  view,
  zoom,
  size: () => props.size,
  frames: () => [props.size, props.against?.size].filter((one) => one !== undefined),
  side: () => side.value,
  split: (value) => {
    emit('split', value);
  },
  current: () => props.split,
});
// the pinch, the one-finger pan and the double tap of a finger on either pane (a mouse takes `zoom`'s own drag and double click through it)
const touch = useTouchStage(zoom, () => {
  if (curtain.value) {
    compare.undoClick();
  }
});

// the owner's tool: the left button and a single finger, read after the zoom's gestures have seen the press
const route = toolRoute({
  view,
  mirror,
  zoom,
  on: () => props.tool,
  tell: (phase, event) => {
    emit('tool', phase, event);
  },
});
const { toImage } = route;

// Space held for a pan ends with its keyup; when the window loses focus or hides, that keyup goes to someone else and the pan would
// stay armed (the tool would never get the left button again), so the hold ends with the window's focus
function letGoOfSpace(): void {
  zoom.release();
}
function letGoWhenHidden(): void {
  if (document.hidden) {
    zoom.release();
  }
}
onMounted(() => {
  window.addEventListener('blur', letGoOfSpace);
  document.addEventListener('visibilitychange', letGoWhenHidden);
});
onBeforeUnmount(() => {
  window.removeEventListener('blur', letGoOfSpace);
  document.removeEventListener('visibilitychange', letGoWhenHidden);
});

/** The view's `pointerdown`: the zoom's gestures first, then the tool if the press is its own (or has become a pinch). */
function pressDown(event: PointerEvent): void {
  touch.down(event);
  route.down(event);
}

/** The view's `pointermove`: the zoom's, and a mouse's hover for the tool's ring. */
function pressMove(event: PointerEvent): void {
  touch.move(event);
  route.move(event);
}

/** A wheel event the owner took for the stage: over its view it zooms at the cursor, over the footer at the centre. */
function wheel(event: WheelEvent): void {
  const over = (element: HTMLElement | null): boolean =>
    event.target instanceof Node && element?.contains(event.target) === true;
  zoom.onWheel(event, over(view.value) || over(mirror.value));
}

defineExpose({
  /** Zooms around the view's centre: `in`, `out`, `fit`, `actual`. */
  command: zoom.command,
  /** Not at fit: Space arms a pan instead of closing. */
  zoomed: zoom.zoomed,
  /** Space is held while zoomed. */
  armed: zoom.armed,
  /** Space went down while zoomed. */
  hold: zoom.hold,
  /** Space went up: disarms and tells whether a drag moved the picture meanwhile. */
  release: zoom.release,
  /** A drag is on (the pan or the curtain's border): Esc belongs to it, it puts the picture or the border back. */
  dragging: computed(() => zoom.dragging.value || compare.dragging.value),
  wheel,
  /** The frame's pixel under a mouse event, or `undefined` before the picture is placed. */
  toImage,
});

// the footer's − and +: the keycaps are the two halves of the «+ / −» entry, in the order the buttons stand
const [zoomInKeys = shortcutKeys('preview.zoom'), zoomOutKeys = shortcutKeys('preview.zoom')] =
  splitKeys(shortcutKeys('preview.zoom'));
// the chevrons: the two halves of the «← / →» entry
const [previousKeys = shortcutKeys('preview.step'), nextKeys = shortcutKeys('preview.step')] =
  splitKeys(shortcutKeys('preview.step'));

// «На всю область»: the footer floats over the picture, so its controls take the scrim like «Назад»
const footScrim = computed(() => floating.value && zoom.zoomed.value);

/** The view switch offers the other view: its icon, name and test id. */
const areaSwitch = computed(() =>
  props.full === true
    ? {
        icon: 'area-collapse' as const,
        label: w().web.shared.ui.imageStage.normalView,
        testid: id('normal-area'),
      }
    : {
        icon: 'area-expand' as const,
        label: w().web.shared.ui.imageStage.fullArea,
        testid: id('full-area'),
      },
);

/** The footer's switch: the mode it names, if it is one. */
function pickMode(value: string): void {
  if (isCompareMode(value)) {
    emit('mode', value);
  }
}

/** The rows of the footer's «Ще» in a comparison: the zoom controls that can work now, in the footer's order. */
const zoomRows = computed<MenuItem[]>(() => [
  { value: 'fit', label: w().web.shared.ui.fit, kbd: shortcutKeys('preview.fit') },
  ...(zoom.canActual.value
    ? [{ value: 'actual', label: '100%', kbd: shortcutKeys('preview.actual') }]
    : []),
  ...(zoom.canOut.value
    ? [{ value: 'out', label: w().web.shared.ui.zoomOut, kbd: zoomOutKeys }]
    : []),
  ...(zoom.canIn.value
    ? [{ value: 'in', label: w().web.features.frameActions.longSide.check, kbd: zoomInKeys }]
    : []),
]);

/** A row of the footer's «Ще»: its zoom command. */
function pickZoom(value: string): void {
  if (value === 'fit' || value === 'actual' || value === 'out' || value === 'in') {
    zoom.command(value);
  }
}

/** The live level is told once the picture is real and placed, at fit too (it is the drawn scale there), except on 100 % where the lit mark says it; never with nothing to show. */
const levelShown = computed(
  () => !props.empty && !props.provisional && zoom.ready.value && zoom.mark.value !== 'actual',
);
const level = computed(() => formatPercent(zoom.percent.value));

// «100%» waits while the size is provisional
const scales = computed(() => [
  { value: 'fit', label: w().web.shared.ui.fit, kbd: shortcutKeys('preview.fit') },
  {
    value: 'actual',
    label: '100%',
    kbd: shortcutKeys('preview.actual'),
    disabled: !zoom.canActual.value,
  },
]);
</script>

<template>
  <div
    class="c-image-stage"
    :class="{ 'c-image-stage_full': floating }"
    :data-testid="id('stage')"
    data-zoom-stage
  >
    <div
      ref="panes"
      class="c-image-stage__panes"
      :class="{ 'c-image-stage__panes_column': compare.axis.value === 'column' }"
    >
      <div
        ref="view"
        class="c-image-stage__view"
        :class="{
          'c-image-stage__view_grab': hand || zoom.armed.value || (zoom.zoomed.value && !tool),
          'c-image-stage__view_grabbing': zoom.dragging.value,
          'c-image-stage__view_compare': comparing,
          'c-image-stage__view_curtain': curtain,
          'c-image-stage__view_tool': tool,
          'c-image-stage__view_room': room,
          'c-image-stage__view_reserve': reserve,
        }"
        :data-testid="id('view')"
        @pointerdown="pressDown"
        @pointermove="pressMove"
        @pointerleave="route.leave"
        @pointerup="touch.up($event)"
        @pointercancel="touch.cancel"
        @click="curtain && compare.clickAt($event)"
        @dblclick="touch.dblclick"
        @auxclick.prevent
      >
        <!-- under the picture, in the view's own coordinates: the picture slides over it; in «Шторка» under both -->
        <c-image-checker
          v-if="checker"
          class="c-image-stage__checker"
          :class="{ 'c-image-stage__checker_under': curtain }"
          :style="{ '--split': String(split) }"
          :zoom="zoom"
          :size="size"
        />
        <c-image-picture
          :key="itemKey"
          class="c-image-stage__picture"
          :class="{ 'c-image-stage__picture_under': curtain }"
          :style="{ '--split': String(split) }"
          :item-key="itemKey"
          :size="size"
          :src="src"
          :stand-in="standIn"
          :zoom="zoom"
          :shown="true"
          :alt="words.alt"
          :testid="testid"
          image-id="image"
          @contextmenu.prevent="emit('menu', $event, 'a')"
        >
          <!-- the owner's layer in the picture's own box and frame pixels, so it zooms and pans with it -->
          <slot name="overlay" :scale="zoom.zoom.value.scale" :to-image="toImage" />
        </c-image-picture>
        <!-- «Шторка»: A shows left of the border, B right of it, each in its own box (so the cut follows the zoom and the pan) -->
        <c-image-checker
          v-if="curtain && against?.checker === true"
          class="c-image-stage__checker c-image-stage__checker_curtain"
          :style="{ '--split': String(againstSplit) }"
          :zoom="zoom"
          :size="againstBox"
          :at="againstBox"
        />
        <c-image-picture
          v-if="curtain && against"
          :key="against.key"
          class="c-image-stage__picture c-image-stage__picture_curtain"
          :style="{ '--split': String(againstSplit) }"
          contain
          :item-key="against.key"
          :size="againstBox"
          :at="againstBox"
          :src="against.src"
          :stand-in="against.standIn"
          :zoom="zoom"
          :shown="true"
          alt="B"
          :testid="`${testid}-against`"
          image-id="image"
          @contextmenu.prevent="emit('menu', $event, 'b')"
        />
        <div
          v-if="curtain && compare.box.value"
          class="c-image-stage__border"
          :class="{ 'c-image-stage__border_dragging': compare.dragging.value }"
          :style="{
            '--border-x': `${String(compare.borderAt(split))}px`,
            '--border-top': `${String(compare.box.value.y)}px`,
            '--border-h': `${String(compare.box.value.height)}px`,
            '--grip-y': `${String(compare.gripY.value ?? 0)}px`,
          }"
          role="separator"
          aria-orientation="vertical"
          :aria-label="w().web.shared.ui.imageStage.boundary"
          :aria-valuenow="splitPercent"
          aria-valuemin="0"
          aria-valuemax="100"
          :data-testid="id('border')"
          @pointerdown="compare.dragBorder"
          @click.stop
        >
          <span class="c-image-stage__grip" aria-hidden="true">
            <c-icon name="chevron-left" />
            <c-icon name="chevron-right" />
          </span>
        </div>
        <c-icon-button
          v-if="hasPrevious"
          class="c-image-stage__nav c-image-stage__nav_prev"
          :class="{ 'c-image-stage__off': floating }"
          :inert="floating"
          icon="chevron-left"
          :label="words.previous"
          :kbd="previousKeys"
          :scrim="zoom.zoomed.value"
          @click="emit('step', 'previous')"
        />
        <c-icon-button
          v-if="hasNext"
          class="c-image-stage__nav c-image-stage__nav_next"
          :class="{ 'c-image-stage__off': floating }"
          :inert="floating"
          icon="chevron-right"
          :label="words.next"
          :kbd="nextKeys"
          :scrim="zoom.zoomed.value"
          @click="emit('step', 'next')"
        />
        <div
          ref="back"
          class="c-image-stage__back"
          :class="{ 'c-image-stage__off': floating }"
          :inert="floating"
        >
          <c-icon-button
            :icon="leave === 'close' ? 'close' : 'back'"
            :label="leave === 'close' ? w().web.shared.ui.close : w().web.shared.ui.back"
            :kbd="closeKbd ?? shortcutKeys('preview.close')"
            :scrim="zoom.zoomed.value"
            :data-testid="id('back')"
            @click="emit('close')"
          />
        </div>
      </div>
      <!-- «Поруч»: the second pane, laid out as the first; the zoom of the first moves both -->
      <div
        v-if="side && against"
        ref="mirror"
        class="c-image-stage__view c-image-stage__view_compare"
        :class="{
          'c-image-stage__view_grab': zoom.zoomed.value || zoom.armed.value,
          'c-image-stage__view_grabbing': zoom.dragging.value,
        }"
        :data-testid="id('view-against')"
        @pointerdown="touch.down"
        @pointermove="touch.move"
        @pointerup="touch.up($event)"
        @pointercancel="touch.cancel"
        @dblclick="touch.dblclick"
        @auxclick.prevent
      >
        <c-image-checker
          v-if="against.checker === true"
          class="c-image-stage__checker"
          :zoom="zoom"
          :size="againstBox"
          :at="againstBox"
        />
        <c-image-picture
          :key="against.key"
          class="c-image-stage__picture"
          contain
          :item-key="against.key"
          :size="againstBox"
          :at="againstBox"
          :src="against.src"
          :stand-in="against.standIn"
          :zoom="zoom"
          :shown="true"
          alt="B"
          :testid="`${testid}-against`"
          image-id="image"
          @contextmenu.prevent="emit('menu', $event, 'b')"
        />
      </div>
    </div>
    <!-- the owner's one floating bar, bottom centre over the picture (the versions; the area mode's tools) -->
    <div
      v-if="$slots.bar"
      class="c-image-stage__bar"
      :class="{ 'c-image-stage__off': floating && !keepBar }"
      :inert="floating && !keepBar"
      :data-testid="id('bar')"
    >
      <slot name="bar" />
    </div>
    <!-- the owner's one control at the stage's top-right, as «Назад» is at the top-left («Правити ділянку»; the comparison's «Інформація» on the phone) -->
    <div
      v-if="$slots.corner"
      class="c-image-stage__corner"
      :class="{ 'c-image-stage__off': floating }"
      :inert="floating"
    >
      <slot name="corner" :scrim="zoom.zoomed.value" />
    </div>
    <!-- the owner's name of the mode that is on, at the stage's top centre; it stays in «На всю область» (the area mode's) -->
    <div v-if="$slots.title" class="c-image-stage__title" :data-testid="id('title')">
      <slot name="title" />
    </div>
    <div class="c-image-stage__foot" :class="{ 'c-image-stage__foot_compare': comparing }">
      <div class="c-image-stage__lead" :class="{ 'c-image-stage__lead_votes': $slots.votes }">
        <!-- the owner's toggles at the left edge, before the counter (the preview's votes); they float with the other controls in «На всю область» -->
        <div
          v-if="$slots.votes"
          class="c-image-stage__votes"
          :class="{ 'c-image-stage__off': floating }"
          :inert="floating"
        >
          <slot name="votes" :scrim="footScrim" />
        </div>
        <div
          class="c-image-stage__readout"
          :class="{ 'c-image-stage__readout_scrim': footScrim, 'c-image-stage__off': floating }"
          :inert="floating"
        >
          <span v-if="counter" class="c-image-stage__count" :data-testid="id('count')">{{
            counter
          }}</span>
          <template v-if="levelShown">
            <span
              v-if="counter"
              class="c-image-stage__divider c-image-stage__divider_level"
              aria-hidden="true"
            />
            <span class="c-image-stage__level" :data-testid="id('level')">{{ level }}</span>
          </template>
          <template v-if="note">
            <span class="c-image-stage__divider" aria-hidden="true" />
            <span class="c-image-stage__note" :data-testid="id('note')">{{ note }}</span>
          </template>
        </div>
      </div>
      <!-- Вписати | 100 % · − · + · the view switch: the scale, then the − beside the +, one group that never splits -->
      <div
        ref="group"
        class="c-image-stage__zoom"
        :class="{ 'c-image-stage__off': hidesGroup }"
        :inert="hidesGroup"
      >
        <!-- the comparison's own controls: the mode, then A and B exchanged -->
        <template v-if="comparing">
          <c-segmented
            class="c-image-stage__mode"
            :model-value="mode"
            :options="compareOptions()"
            :label="w().web.shared.ui.imageStage.compare"
            :data-testid="id('mode')"
            @pick="pickMode"
          />
          <c-icon-button
            icon="swap"
            :label="w().web.shared.ui.imageStage.swap"
            :scrim="footScrim"
            :data-testid="id('swap')"
            @click="emit('swap')"
          />
          <span class="c-image-stage__divider" aria-hidden="true" />
        </template>
        <template v-if="!empty">
          <c-segmented
            class="c-image-stage__scale c-image-stage__loose"
            :model-value="zoom.mark.value"
            :options="scales"
            :label="w().web.shared.ui.imageStage.scale"
            @pick="(value) => zoom.command(value === 'fit' ? 'fit' : 'actual')"
          />
          <c-icon-button
            class="c-image-stage__loose"
            icon="subtract"
            :label="w().web.shared.ui.zoomOut"
            :kbd="zoomOutKeys"
            :scrim="footScrim"
            :disabled="!zoom.canOut.value"
            :data-testid="id('zoom-out')"
            @click="zoom.command('out')"
          />
          <c-icon-button
            class="c-image-stage__loose"
            icon="add"
            :label="w().web.features.frameActions.longSide.check"
            :kbd="zoomInKeys"
            :scrim="footScrim"
            :disabled="!zoom.canIn.value"
            :data-testid="id('zoom-in')"
            @click="zoom.command('in')"
          />
          <!-- a comparison's footer is wide: below the width it has room for, the scale and the − + stand in this «Ще» -->
          <c-more-menu
            v-if="comparing"
            class="c-image-stage__tight"
            :entries="zoomRows"
            :scrim="footScrim"
            :testid="id('zoom-more')"
            @pick="pickZoom"
          />
        </template>
        <c-icon-button
          v-if="full !== undefined"
          :icon="areaSwitch.icon"
          :label="areaSwitch.label"
          :kbd="shortcutKeys('preview.full-area')"
          :reason="fullReason"
          :scrim="footScrim"
          :data-testid="areaSwitch.testid"
          @click="emit('fullArea', !full)"
        />
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the picture's area with the footer strip under it, which never covers the picture
.c-image-stage
  // a container: a narrow stage lets go of the level, then of the counter, so the votes and the zoom group keep their room
  container: stage / inline-size
  position: relative
  display: grid
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: minmax(0, 1fr) auto
  min-width: 0
  min-height: 0
  +surface(gallery)

// the room the foot of the view keeps for the floating bar: the bar, the air above the strip, and a little over the bar
$bar-reserve: size(viewer-bar-h) + space(4) + space(2)
// the bar's foot: the footer strip and the air above it
$bar-foot: stage-foot() + space(4)

// the area above the footer: the view alone, or in a comparison's «Поруч» two panes of equal size side by side or stacked
.c-image-stage__panes
  display: flex
  min-width: 0
  min-height: 0

.c-image-stage__panes_column
  flex-direction: column

// the view: its padding is the room kept around the picture at fit (use-zoom reads it), the same with or without
// the side panel; at the sides 60 px (`stage-gutter`: a chevron's 20 px inset + its 32 px box + 8 px of air, the air under «Назад»), so a fitted
// picture stays clear of ‹ ›; the picture itself is placed at the view's top-left and moved by its transform
.c-image-stage__view
  position: relative
  flex: 1 1 0
  min-width: 0
  min-height: 0
  padding: space(6) size(stage-gutter)
  overflow: hidden
  overscroll-behavior: contain
  touch-action: none
  user-select: none
  cursor: default

// a comparison has no chevrons to keep clear of: the same room on every side, and a hairline between the two panes
.c-image-stage__view_compare
  padding: space(6)

// the owner's tool draws past the picture's edges: the fit leaves room round it (the foot keeps the bar's, below)
.c-image-stage__view_room
  --room-x: calc(#{size(stage-gutter)} + 3 * #{space(10)})
  --room-y: calc(2 * #{space(10)})
  +zoom-room(var(--room-x), var(--room-y))

// the owner's floating bar stands in the foot of the view (its height and the air above the footer strip), whether or not it is drawn
.c-image-stage__view_reserve
  padding-bottom: $bar-reserve

.c-image-stage__panes > .c-image-stage__view_compare + .c-image-stage__view_compare
  +hairline(left)

.c-image-stage__panes_column > .c-image-stage__view_compare + .c-image-stage__view_compare
  +hairline(top)

// a curtain's border is a handle along the whole picture at fit (a click puts it there, a drag moves it); zoomed a drag pans (`__view_grab`, below)
.c-image-stage__view_curtain
  cursor: ew-resize

// the owner's tool has the pointer (its own ring marks the spot); Space still arms the pan, which takes the hand below
.c-image-stage__view_tool
  cursor: crosshair

.c-image-stage__view_grab
  cursor: grab

.c-image-stage__view_grabbing
  cursor: grabbing

// the picture's box stands at the view's top-left, the origin of its transform; the corner radius is divided by the
// scale so the corner looks the same at any level
.c-image-stage__picture
  position: absolute
  top: 0
  left: 0
  --picture-radius: calc(#{radius(sm)} / var(--zoom-s))
  border-radius: var(--picture-radius)
  box-shadow: shadow(1)

// «Шторка»: A shows left of the border and B right of it, each cut in its own box (the cut follows the zoom and the pan), so a
// frame of another shape leaves the stage's colour, not the other frame, past its edge
.c-image-stage__picture_under,
.c-image-stage__checker_under
  clip-path: inset(0 calc((1 - var(--split)) * 100%) 0 0)

.c-image-stage__picture_curtain,
.c-image-stage__checker_curtain
  clip-path: inset(0 0 0 calc(var(--split) * 100%))

// half the grip: how far from the view's edge a border past that edge stands, so its grip stays whole on screen
$grip-half: calc(#{size(icon-btn)} / 2)
// the border's place in the view: at the split, kept between the two edges by half the grip
$border-left: clamp(#{$grip-half}, var(--border-x), calc(100% - #{$grip-half}))

// the border: a 2 px line down the picture's height with a grip in the middle of what is in view; its hit area is a touch target wide, centred on the line.
// A zoomed picture whose border lies past an edge of the view keeps it drawn at that edge (the split itself unchanged), so it can be grabbed and
// pulled back; it stands at its place again once that place is in view
.c-image-stage__border
  position: absolute
  top: var(--border-top)
  left: $border-left
  width: size(touch-target)
  height: var(--border-h)
  transform: translateX(-50%)
  cursor: ew-resize
  touch-action: none
  &::before
    content: ''
    position: absolute
    top: 0
    bottom: 0
    left: 50%
    transform: translateX(-50%)
    width: size(ring)
    background: icon-ink(1)
    box-shadow: shadow(1)

.c-image-stage__grip
  position: absolute
  top: var(--grip-y)
  left: 50%
  display: flex
  align-items: center
  justify-content: center
  width: size(icon-btn)
  height: size(icon-btn)
  transform: translate(-50%, -50%)
  border-radius: radius(round)
  +on-picture(icon)

// the checkerboard's layer shares the picture's origin and its corner radius (on screen, not divided by a scale)
.c-image-stage__checker
  position: absolute
  --checker-radius: #{radius(sm)}

.c-image-stage__nav
  position: absolute
  top: 50%
  transform: translateY(-50%)

// the chevrons stand in the corner columns: ‹ at «Назад»'s 16 px, › at the footer's right edge
.c-image-stage__nav_prev
  left: space(4)

.c-image-stage__nav_next
  right: space(4)

// «Назад» floats 16 px down and in from the stage's top-left, in both views (nothing of the window's own × is near it)
.c-image-stage__back
  position: absolute
  top: space(4)
  left: space(4)

.c-image-stage__corner
  position: absolute
  top: space(4)
  right: space(4)

// the mode's name stands on the stage's axis, at the height of «Назад» and the corner
.c-image-stage__title
  position: absolute
  top: space(4)
  left: 50%
  transform: translateX(-50%)
  pointer-events: none

// the owner's one bar (`+viewer-bar`): bottom centre of the view, `space(4)` above the footer strip, at most the view less the chevrons' gutters
.c-image-stage__bar
  bottom: $bar-foot
  +viewer-bar(2 * size(stage-gutter))

// «На всю область» has no strip: a bar that stays (the area mode's tools) stands on the group's own 16 px line
.c-image-stage_full .c-image-stage__bar
  bottom: space(4)

// «На всю область» shows the picture alone: the extras are gone (and `inert`, so no Tab stop); their keys stay with the owner
.c-image-stage__off
  opacity: 0
  pointer-events: none

// the footer is a strip of the panel's surface under the picture: the counter, the level between the two
// fixed states, and the scale, with the segmented well recessed against it. The strip holds one box height, the
// action bar's: the zoom group is one row of 36 px (`+row`): the well is 36 px with 32 px items, level with the − + and the switch beside it, so the strip is 60 px
// (`stage-foot()`, which the owners that clear the strip read too); it holds that height while the group is empty (a picture that cannot be shown draws no controls)
.c-image-stage__foot
  display: flex
  align-items: center
  justify-content: space-between
  min-height: stage-foot()
  padding: space(3) space(4)
  +surface(panel)
  +hairline(top)

// «На всю область»: no strip (no surface, no hairline, no grid row) — the view takes the whole height and the readout and
// the group float over the picture, 16 px up and in from the left as «Назад» stands, the right end in the window ✕'s
// 16 px column; only the two boxes catch the pointer, the rest of the line is the picture's
// a comparison's footer carries more: on a narrow stage the scale and the − + move into «Ще» (the button is drawn only there), and the
// two lines of controls wrap instead of one covering the other
.c-image-stage__tight
  display: none

+container-below(stage, stage-compare-tight)
  .c-image-stage__foot_compare
    flex-wrap: wrap
    gap: space(2) space(1)

  .c-image-stage__foot_compare .c-image-stage__loose
    display: none

  .c-image-stage__foot_compare .c-image-stage__tight
    display: inline-flex

+container-below(stage, stage-no-level)
  // the group wraps too, so the stage keeps the screen's width: a nowrap group is wider than a phone's footer
  .c-image-stage__foot_compare .c-image-stage__zoom
    flex-wrap: wrap
    justify-content: flex-end
    min-width: 0

.c-image-stage_full .c-image-stage__foot
  position: absolute
  right: 0
  bottom: 0
  left: 0
  min-height: 0
  padding: 0 space(4) space(4)
  background: none
  box-shadow: none
  pointer-events: none

.c-image-stage_full .c-image-stage__votes,
.c-image-stage_full .c-image-stage__readout,
.c-image-stage_full .c-image-stage__zoom
  pointer-events: auto

// the left cluster: the owner's toggles, then the counter and the level
.c-image-stage__lead
  display: flex
  align-items: center
  gap: space(1)
  min-width: 0

.c-image-stage__votes
  display: flex
  align-items: center
  gap: space(1)

// the toggles stand at the 20 px edge, so the readout's pill is no longer pulled back over it
.c-image-stage__lead_votes .c-image-stage__readout
  margin-left: 0

.c-image-stage__zoom
  +row(slider)
  display: flex
  gap: space(1)
  // the group keeps its row's height while empty, also where the footer floats (`full`): no jump when paging onto a picture that cannot be shown
  min-height: var(--row-h)

// whole-pixel items (text widths are fractional): the well, and so the − and + beside it, stay on the pixel grid at DPR 1
.c-image-stage__scale
  --fit-w: #{space(10) * 2}
  // wider than «100%» itself (59.8 px): a min-width under the content left − on half pixels
  --actual-w: #{space(10) + space(6)}

.c-image-stage__scale :deep(.c-segmented__item:first-of-type)
  min-width: var(--fit-w)

.c-image-stage__scale :deep(.c-segmented__item:last-of-type)
  min-width: var(--actual-w)

.c-image-stage_full
  grid-template-rows: minmax(0, 1fr)

.c-image-stage__readout
  display: flex
  align-items: center
  gap: space(3)
  // the pill's padding is always there and pulled back by the margin, so the text never moves between fit and zoom
  margin-left: -(space(3))
  padding: 0 space(3)

// «На всю область»: the pill's box starts on the 16 px corner column of «Назад» and ‹ (its text sits 12 px further in)
.c-image-stage_full .c-image-stage__readout
  margin-left: 0

// zoomed in «На всю область» the readout is a small pill on the icon buttons' shade, so the numbers read over any picture
.c-image-stage__readout_scrim
  height: size(icon-btn)
  border-radius: radius(sm)
  +on-picture

.c-image-stage__readout_scrim .c-image-stage__count,
.c-image-stage__readout_scrim .c-image-stage__level,
.c-image-stage__readout_scrim .c-image-stage__note
  +tone(1)

.c-image-stage__count
  +text(label)
  font-variant-numeric: tabular-nums

.c-image-stage__divider
  +divider-vertical

.c-image-stage__level
  +text(label, 1)
  font-variant-numeric: tabular-nums

.c-image-stage__note
  +text(label, 3)

// a narrow stage: the level goes first, then the counter (the owner's toggles and the zoom group stay)
+container-below(stage, stage-no-level)
  .c-image-stage__divider_level,
  .c-image-stage__level
    display: none

+container-below(stage, stage-no-count)
  .c-image-stage__lead_votes .c-image-stage__readout
    display: none
</style>
