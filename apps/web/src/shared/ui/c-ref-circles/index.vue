<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  formatPercent,
  fractionPercent,
  shortcutPressed,
  TOUCH_QUERY,
  trackPress,
  useLongPress,
  useMediaQuery,
  zoomsByWheel,
} from '../../lib/index.ts';
import CIcon from '../icons/c-icon/index.vue';
import CRemoveBadge from '../c-remove-badge/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import { circleLook, circleName, isRemovable, placeCircles, scrollDelta } from './ref-circles.ts';
import { columnAt, planDrag } from './ref-reorder.ts';

import type { Press } from '../../lib/index.ts';
import type { CircleStack, PlacedCircle, RefCircleItem } from './ref-circles.ts';
import type { DropTarget } from './ref-reorder.ts';

/**
 * `<c-ref-circles :items="…" removable reorderable aimable small @pick @remove @move @menu />` — one line of true circles in two stacks: the base's
 * (the base, then its mask, black and white, overlapping it) and the references'. Each stack is its own line of 60 px
 * circles overlapping by 20; `small` (the viewer) is 40 px overlapping by 10. The stacks never overlap each other: a gap of `space(3)` (`space(2)` small)
 * lies between them; only the references' stack tightens as an avatar stack when the room runs out (the last circle lies whole, the columns before it
 * narrow together). A circle is `border-radius: 50%` with `corner-shape: round`, never the global squircle, which at 50% draws a rounded square.
 * Each picture is clipped round (`object-fit: cover`), ringed by an `outline` (never a `border`, which would shift the row) in the colour of the
 * surface under the stack (`--stack-ring`, set by the host; the panel's by default); every ring is 4 px (`ref-ring`) and none is lit: the base stands in a stack of its own.
 * In a stack the first circle lies on top and each next one under the one before it; only the hovered or focused circle rises above them all. The row is
 * its own stacking context (`isolation`), so a drop overlay laid over it always covers it. No count and no label: the name and the action live in the tooltip.
 * A `fill` circle is a version being drawn (its picture under a veil that lifts as the share grows, the percent in the middle) and a
 * `queued` one a seed that waits (the queue icon and its place at the bottom): the history's cells of the card's own request.
 * A press on a circle reports `pick`; a `plain` circle (nothing to open) is not a button unless it is removable (then Tab reaches it and a press does nothing). `removable` (or an item's own `removable`) adds a remove badge
 * (`c-remove-badge`) on the circle's top-right edge, under the pointer or focus (none on a screen with no hover, where a long press opens the menu): it reports `remove` and not `pick`,
 * and Delete on a focused circle removes it too; the body of the circle never removes. The badge is no Tab stop (each circle is one) and hides while its circle is dragged. `reorderable` lets a circle be dragged by the pointer (mouse,
 * touch, pen), sideways only: a reference moves along the references' stack, the others sliding into the room it leaves (a `translate`, no layout change);
 * with `aimable` (the model edits from a base) it may go on to the base stack's side, and once its centre crosses the references' left edge it aims at
 * the base: it wears a near-white outline and nothing else moves. The base may be dragged right into the references' stack, the references from its place on sliding right to make room as a reorder does. Letting go
 * reports `move` once (the circle's key and where it lands, a `DropTarget`); a press that moves less than a few px is still a plain press (`pick`), and
 * Esc or a right click during a drag puts everything back (the press is `trackPress`, the one lifecycle of every drag). The mask is never dragged and
 * never a drop target. No tooltip speaks while a press is held or a drag runs. The browser's own drag of a picture is cancelled: it would carry the image out as a file to the window's drop zones. A right click
 * or a finger's long press on a circle reports `menu` (the circle's key and the point) for the host's menu of that circle; a long press first ends a drag in
 * progress. The host decides what the events do.
 */
const props = defineProps<{
  items: readonly RefCircleItem[];
  /** Each circle has a remove badge that reports `remove` (an item's own `removable` overrides it). */
  removable?: boolean;
  /** Each circle but the mask can be dragged; `move` reports where it landed. */
  reorderable?: boolean;
  /** A reference may be dragged to the base (the model edits from a base): `move` then reports the base stack. */
  aimable?: boolean;
  /** The viewer's smaller circles (40 px overlapping by 10). */
  small?: boolean;
  /**
   * The viewer's history: squares of the same size (the smallest corner radius) in one row with one gap, never overlapping, the row scrolling
   * sideways inside its box (the wheel too) and keeping the current version (the open one, else the main) in sight. The marks, the press, the
   * badge, the menu and the work arc are the circles'.
   */
  square?: boolean;
}>();
const emit = defineEmits<{
  /** A press on the circle `key`; `event` is the click, for the host that reads a modifier off it. */
  pick: [key: string, event: MouseEvent];
  remove: [key: string];
  /** The circle `key` was dragged and let go over `to`: the base, or place `at` of the references' stack. */
  move: [key: string, to: DropTarget];
  /** A right click or a finger's long press on a circle: where, for the host's menu of that circle. */
  menu: [key: string, point: { x: number; y: number }];
}>();

// the long press of a finger asks for the circle's menu as a right click does; `menuKey` is the circle under the finger
let menuKey = '';
const longPress = useLongPress((point) => {
  tracking?.cancel();
  emit('menu', menuKey, point);
});

/** A right click: the menu of the circle, unless the long press of the same touch has asked for it already. */
function onContextMenu(event: MouseEvent, key: string): void {
  if (!longPress.consume()) {
    emit('menu', key, { x: event.clientX, y: event.clientY });
  }
}

/** A circle placed in its stack: where it stands in the drawn order, in its stack, and what it looks like. */
interface Entry extends PlacedCircle {
  index: number;
  /** The place in its stack (0 is on top). */
  at: number;
  look: ReturnType<typeof circleLook>;
  /** The circle has a remove badge. */
  badge: boolean;
  /** The whole percent of a `fill` circle; undefined for the rest. */
  fillPercent: number | undefined;
  /** The part of a `fill` circle still under the veil, in whole percent. */
  veilPercent: number | undefined;
  /** The whole percent of a `progress` circle's arc; undefined while it draws none. */
  donePercent: number | undefined;
}

/** A screen with no hover (a finger): no badge is drawn there; a tap opens the circle, a long press opens its menu with «Прибрати». */
const touch = useMediaQuery(TOUCH_QUERY);

const placed = computed<Entry[]>(() => {
  const own: Record<CircleStack, number> = { base: 0, refs: 0 };
  return placeCircles(props.items).map((circle, index) => ({
    ...circle,
    index,
    at: (own[circle.stack] += 1) - 1,
    look: circleLook(circle, isRemovable(circle, props.removable === true)),
    badge: isRemovable(circle, props.removable === true),
    fillPercent: circle.fill === undefined ? undefined : fractionPercent(circle.fill),
    veilPercent: circle.fill === undefined ? undefined : 100 - fractionPercent(circle.fill),
    donePercent: circle.progress == null ? undefined : fractionPercent(circle.progress),
  }));
});

/** The layer above every circle, which the hovered one takes. */
const topLayer = computed(() => placed.value.length + 1);

/** The stacks drawn, in order: the base's, then the references'; one with no circle is not drawn; `lead` is how many lie under the first. */
const stacks = computed(() =>
  (['base', 'refs'] as const).flatMap((stack) => {
    const items = placed.value.filter((circle) => circle.stack === stack);
    return items.length === 0 ? [] : [{ stack, items, lead: items.length - 1 }];
  }),
);

/**
 * The remove key on a focused circle removes it, as on a chip. The press is the circle's alone (the gallery's Delete must not hear it),
 * and focus moves to the circle that takes its place (or the one before), so the next press stays in the row.
 */
function onKey(event: KeyboardEvent, circle: Entry): void {
  if (circle.badge && shortcutPressed(event, 'chip') === 'generate.chip-remove') {
    event.preventDefault();
    event.stopPropagation();
    emit('remove', circle.key);
    void nextTick(() => focusNear(circle.index));
  }
}

/** Focuses the button of the circle now drawn at `at`, or the last one before it that is a button. */
function focusNear(at: number): void {
  for (let index = Math.min(at, targets.value.length - 1); index >= 0; index -= 1) {
    const button = targets.value[index]?.querySelector<HTMLElement>('button.c-ref-circles__circle');
    if (button !== null && button !== undefined) {
      button.focus();
      return;
    }
  }
}

const targets = ref<(HTMLElement | null)[]>([]);

/** A press on a circle that may become a drag: the places of the circles drawn, measured when it began. */
interface Grip {
  startX: number;
  /** The pressed circle's index in the drawn order. */
  index: number;
  lefts: number[];
  stacks: CircleStack[];
  size: number;
  room: number | undefined;
}

/** What the row shows while a circle is dragged: the dragged one and how far it is from its place, whether it aims at the base, where it would land, each circle's slide. */
interface Dragging {
  index: number;
  dx: number;
  aim: boolean;
  target: DropTarget | null;
  shifts: number[];
}

let grip: Grip | undefined;
let tracking: Press | undefined;
const dragging = ref<Dragging | null>(null);
/** A press on a circle is held (it may still become a drag): no tooltip speaks while it is. */
const pressing = ref(false);

/** The sideways offset of circle `index` now: the pointer's for the dragged one, the slide for the others. */
function shiftOf(index: number): number {
  const drag = dragging.value;
  if (drag === null) {
    return 0;
  }
  return index === drag.index ? drag.dx : (drag.shifts[index] ?? 0);
}

/** The left edge of the nearest ancestor that clips the row (the panel's scroll box), or 0 with none. */
function clipLeft(el: HTMLElement): number {
  for (let up = el.parentElement; up !== null; up = up.parentElement) {
    if (getComputedStyle(up).overflowX !== 'visible') {
      return up.getBoundingClientRect().left + up.clientLeft;
    }
  }
  return 0;
}

/** How far circle `own` may go left and keep its outline inside the box that clips the row; undefined with no layout to measure. */
function roomOf(own: HTMLElement): number | undefined {
  const box = own.getBoundingClientRect();
  return box.width === 0
    ? undefined
    : box.left - clipLeft(own) - (Number.parseFloat(getComputedStyle(own).outlineWidth) || 0);
}

function measure(index: number, startX: number): Grip | undefined {
  const own = targets.value[index];
  if (own === null || own === undefined) {
    return undefined;
  }
  return {
    room: roomOf(own),
    startX,
    index,
    // the places are the circles' layout edges, never the drag's translate
    lefts: placed.value.map((circle) => targets.value[circle.index]?.offsetLeft ?? 0),
    stacks: placed.value.map((circle) => circle.stack),
    size: own.offsetWidth,
  };
}

/** The pointer is `dx` from where the press began: the circle follows and the row shows what a drop would do (`planDrag`). */
function follow(held: Grip, dx: number): void {
  const plan = planDrag(held, held.index, dx, props.aimable === true);
  dragging.value = {
    index: held.index,
    dx: plan.shift,
    aim: plan.aim,
    target: plan.target,
    shifts: plan.shifts,
  };
}

function onDown(event: PointerEvent, circle: Entry): void {
  menuKey = circle.key;
  longPress.start(event);
  if (props.reorderable !== true || circle.fixed || grip !== undefined || event.button !== 0) {
    return;
  }
  const held = measure(circle.index, event.clientX);
  if (held === undefined) {
    return;
  }
  const captureEl = targets.value[circle.index];
  grip = held;
  pressing.value = true;
  tracking = trackPress(event, {
    axis: 'x',
    // the circle captures the pointer once it is a drag: a plain press keeps its own click target
    ...(captureEl === null || captureEl === undefined ? {} : { captureEl }),
    onMove: (next) => {
      follow(held, next.clientX - held.startX);
    },
    onEnd: ({ how, moved }) => {
      const target = dragging.value?.target;
      grip = undefined;
      tracking = undefined;
      pressing.value = false;
      dragging.value = null;
      if (how === 'up' && moved && target !== null && target !== undefined) {
        emit('move', circle.key, target);
      }
    },
  });
}

/**
 * The circle whose column the pointer is in, lifted above its neighbours; null with the pointer off the row (the lift is by column, never by the raised
 * body). The pointer on a circle's remove badge, which hangs over the next column, keeps that circle lifted: the badge stops its moves and takes the lift.
 */
const lifted = ref<number | null>(null);

function onMove(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && dragging.value === null) {
    const lefts = targets.value.flatMap((el) =>
      el === null || el === undefined ? [] : [el.getBoundingClientRect().left],
    );
    lifted.value = columnAt(lefts, event.clientX);
  }
}

/** Ends a drag in progress without reporting anything (the row changed under it, or it unmounts): the row is at rest again. */
function settle(): void {
  tracking?.cancel();
}

/**
 * The stacking of a circle: the first of a stack on top, the dragged one above all; the open version (not the main) above its neighbours but
 * under the hovered circle.
 */
function zOf(circle: Entry, inStack: number): number {
  if (dragging.value?.index === circle.index) {
    return placed.value.length + 2;
  }
  return circle.ring === 'open' ? placed.value.length : inStack - circle.at;
}

/** The circle whose remove badge has the pointer or the focus: its own hint holds back while the badge's speaks. */
const overBadge = ref<string | null>(null);

function onPick(key: string, event: MouseEvent): void {
  emit('pick', key, event);
}

const rootEl = ref<HTMLElement | null>(null);

/** A square row wider than its box: the wheel's vertical turn moves it sideways (a mouse has no other way); Ctrl is the browser's zoom. */
function onWheel(event: WheelEvent): void {
  const row = rootEl.value;
  if (
    props.square !== true ||
    row === null ||
    zoomsByWheel(event) ||
    row.scrollWidth <= row.clientWidth ||
    Math.abs(event.deltaY) <= Math.abs(event.deltaX)
  ) {
    return;
  }
  event.preventDefault();
  row.scrollLeft += event.deltaY;
}

/** The current version of a square row: the open one, else the main. */
const currentKey = computed(
  () =>
    (
      props.items.find((item) => item.mark === 'open') ??
      props.items.find((item) => item.mark === 'main')
    )?.key,
);

/** Scrolls a square row just enough to bring the current version, ring and all, into its box. */
function showCurrent(): void {
  const row = rootEl.value;
  const own = row?.querySelector<HTMLElement>('[data-ring="open"], [data-ring="base"]');
  if (props.square !== true || row === null || own === null || own === undefined) {
    return;
  }
  const ring = Number.parseFloat(getComputedStyle(own).outlineWidth) || 0;
  row.scrollLeft += scrollDelta(own.getBoundingClientRect(), row.getBoundingClientRect(), ring);
}
watch(currentKey, showCurrent, { flush: 'post' });
onMounted(showCurrent);

// the row changed under a drag (a drop added a reference, a remove badge took one): the places measured are stale
watch(
  () => props.items.map((one) => one.key).join('\n'),
  () => {
    settle();
    lifted.value = null;
  },
);
onBeforeUnmount(settle);
</script>

<template>
  <!-- the stacking is the circles' order reversed: the first of a stack on top, the hovered one above all (`--c-ref-circles-top`) -->
  <span
    ref="rootEl"
    class="c-ref-circles"
    :class="{
      'c-ref-circles_small': small === true,
      'c-ref-circles_square': square === true,
      'c-ref-circles_dragging': dragging !== null,
    }"
    :style="{ '--c-ref-circles-top': topLayer }"
    role="group"
    @pointermove="onMove"
    @pointerleave="lifted = null"
    @wheel="onWheel"
  >
    <span
      v-for="group in stacks"
      :key="group.stack"
      class="c-ref-circles__stack"
      :class="[
        `c-ref-circles__stack_${group.stack}`,
        { 'c-ref-circles__stack_many': group.items.length > 1 },
      ]"
      :style="{ '--c-ref-circles-lead': group.lead }"
      :data-stack="group.stack"
    >
      <span
        v-for="circle in group.items"
        :key="circle.key"
        :ref="(el: unknown) => (targets[circle.index] = el as HTMLElement | null)"
        class="c-ref-circles__item"
        :class="{
          'c-ref-circles__item_base': circle.ring === 'base',
          'c-ref-circles__item_open': circle.ring === 'open',
          'c-ref-circles__item_aimed': dragging?.index === circle.index && dragging.aim,
          'c-ref-circles__item_muted': circle.look.dimmed,
          'c-ref-circles__item_mask': circle.mask === true,
          'c-ref-circles__item_reorderable': reorderable === true && !circle.fixed,
          'c-ref-circles__item_held': dragging?.index === circle.index,
          'c-ref-circles__item_lifted': lifted === circle.index,
        }"
        :style="{
          '--c-ref-circles-z': zOf(circle, group.items.length),
          '--c-ref-circles-shift': `${String(shiftOf(circle.index))}px`,
        }"
        :data-ring="circle.ring"
        data-testid="ref-circle"
        @pointerdown="onDown($event, circle)"
        @pointermove="longPress.move"
        @pointerup="longPress.end"
        @pointercancel="longPress.end"
        @contextmenu.prevent="onContextMenu($event, circle.key)"
        @dragstart.prevent
      >
        <component
          :is="circle.look.button ? 'button' : 'span'"
          class="c-ref-circles__circle"
          :class="{
            'c-ref-circles__circle_plain': !circle.look.button || circle.plain === true,
            'c-ref-circles__circle_pulse': circle.pulse === true,
          }"
          :type="circle.look.button ? 'button' : undefined"
          :aria-label="circleName(circle)"
          :data-takes-remove="circle.badge ? '' : undefined"
          @click="!circle.look.button || circle.plain === true || onPick(circle.key, $event)"
          @keydown="onKey($event, circle)"
        >
          <img
            v-if="circle.look.picture !== undefined"
            class="c-ref-circles__picture"
            :src="circle.look.picture"
            alt=""
            draggable="false"
          />
          <span
            v-else-if="circle.mask === true"
            class="c-ref-circles__glyph"
            :class="{ 'c-ref-circles__glyph_gone': circle.look.dimmed }"
            aria-hidden="true"
            data-testid="ref-circle-glyph"
          />
          <c-icon
            v-else-if="circle.queued === undefined"
            class="c-ref-circles__none"
            :class="{ 'c-ref-circles__none_gone': circle.look.dimmed }"
            name="image"
          />
          <template v-else>
            <c-icon class="c-ref-circles__none" name="queue" />
            <span class="c-ref-circles__place" data-testid="ref-circle-place">{{
              circle.queued
            }}</span>
          </template>
          <!-- a version being drawn: the veil above the level it has reached, its percent in the centre -->
          <template v-if="circle.fillPercent !== undefined">
            <span
              class="c-ref-circles__veil"
              :style="{ '--c-ref-circles-veil': `${String(circle.veilPercent)}%` }"
              aria-hidden="true"
            />
            <span class="c-ref-circles__percent" data-testid="ref-circle-percent">{{
              formatPercent(circle.fillPercent)
            }}</span>
          </template>
        </component>
        <!-- a work in progress: its share done, as an arc where the ring is -->
        <span
          v-if="circle.donePercent !== undefined"
          class="c-ref-circles__progress"
          :style="{ '--c-ref-circles-done': `${String(circle.donePercent)}%` }"
          aria-hidden="true"
          data-testid="ref-circle-progress"
        />
        <c-remove-badge
          v-if="circle.badge && !touch && dragging?.index !== circle.index"
          class="c-ref-circles__remove"
          tabindex="-1"
          :label="
            circle.removeLabel ??
            w().web.shared.ui.refCircleRemove(circleName(circle).split(': ')[0] ?? '')
          "
          data-testid="ref-circle-remove"
          @click="emit('remove', circle.key)"
          @pointerenter="lifted = circle.index"
          @pointermove.stop
          @over="(on: boolean) => (overBadge = on ? circle.key : null)"
        />
        <c-tooltip
          :target="targets[circle.index] ?? null"
          :text="overBadge === circle.key || pressing || dragging !== null ? '' : circle.hint"
          :kbd="circle.kbd"
        />
      </span>
    </span>
  </span>
</template>

<style lang="sass" scoped>
// the remove badge sits on the circle's edge at 45° from its top right (a bounding-box corner is empty air): (1 − cos 45°) / 2 of the
// side, less half the badge
$edge: .1465

// the two sizes: 60 px overlapping by 20 in the parameters panel, 40 overlapping by 10 in the viewer (`small`)
.c-ref-circles
  --c-ref-circles-size: #{size(ref-circle)}
  --c-ref-circles-overlap: #{size(ref-overlap)}
  --c-ref-circles-gap: #{space(3)}
  // the lint takes a variable, not a calc, as these values: each length the sizes give is a property of its own, resolved
  // here, so `small` (which sets the two above on this same element) changes them all
  --c-ref-circles-step: calc(var(--c-ref-circles-size) - var(--c-ref-circles-overlap))
  --c-ref-circles-badge: calc(var(--c-ref-circles-size) * #{$edge} - #{size(icon) * .5})
  // its own stacking context: the circles' z-indexes stay inside the row, so a drop overlay over it covers them all
  isolation: isolate
  // the stacks side by side, a gap between them; the base's stack keeps its size, the references' narrows when the line has less room
  display: inline-flex
  gap: var(--c-ref-circles-gap)
  align-items: center
  max-width: 100%
  // the circles' outline (4 px, `ref-ring`) is part of their look: the row leaves it room at both ends
  padding: 0 size(ref-ring)

.c-ref-circles_small
  --c-ref-circles-size: #{size(ref-circle-sm)}
  --c-ref-circles-overlap: #{size(ref-overlap-sm)}
  --c-ref-circles-gap: #{space(2)}

// the history's squares: the same 60 px, the smallest radius, one gap between (wide enough for both rings), never overlapping. The row is its own
// scroller (no bar drawn): it is as tall as its squares and their rings, so the bar around it keeps its height, and the rings are not cut
.c-ref-circles_square
  --c-ref-circles-gap: #{space(3)}
  // the badge sits in the square's own corner: the scroller would cut one hung outside it
  --c-ref-circles-badge: 0
  min-width: 0
  padding: size(ref-ring)
  overflow-x: auto
  overflow-y: hidden
  overscroll-behavior-x: contain
  scroll-padding-inline: size(ref-ring)
  scrollbar-width: none

.c-ref-circles_square .c-ref-circles__stack
  display: flex
  flex: none
  gap: var(--c-ref-circles-gap)

.c-ref-circles_square .c-ref-circles__item
  flex: none
  +squircle(xs)

.c-ref-circles_square .c-ref-circles__circle,
.c-ref-circles_square .c-ref-circles__picture
  +squircle(xs)

// the work arc runs round the square's ring: a ring-wide band cut from the box that lies over the outline
.c-ref-circles_square .c-ref-circles__progress
  --c-ref-circles-arc: #{radius(xs) + size(ref-ring)}
  border-radius: var(--c-ref-circles-arc)
  corner-shape: squircle
  padding: size(ref-ring)
  mask-image: linear-gradient(black, black), linear-gradient(black, black)
  mask-clip: content-box, border-box
  mask-composite: exclude

// one stack, one line: a column per circle, as wide as the circle less its overlap, the last as wide as the circle; when the line has less room
// the columns before the last narrow together (a track's size is at most its step), and each circle, fixed in size, lies further over the next
.c-ref-circles__stack
  display: grid
  grid-template-columns: var(--c-ref-circles-size)
  align-items: center

.c-ref-circles__stack_many
  grid-template-columns: repeat(var(--c-ref-circles-lead), minmax(0, var(--c-ref-circles-step))) var(--c-ref-circles-size)

// the base's stack never gives room away: the references' is the one that tightens
.c-ref-circles__stack_base
  flex: none

// the first circles lie over the start of the one after them (a circle is wider than its column; the stacking runs against the order,
// `--c-ref-circles-z`); the outline is the surface colour, which cuts the edge between the two
.c-ref-circles__item
  position: relative
  z-index: var(--c-ref-circles-z)
  justify-self: start
  width: var(--c-ref-circles-size)
  height: var(--c-ref-circles-size)
  +stack-circle
  // a drag slides the circles by `translate`, never by layout; at rest the shift is 0
  translate: var(--c-ref-circles-shift, 0) 0
  // the lift follows the pointer's column (`lifted`), not the body that is under it: the lifted circle covers the crescent of the one before it
  &:focus-within,
  &.c-ref-circles__item_lifted
    z-index: var(--c-ref-circles-top)

// a circle that can be dragged: the pointer drives it sideways, the page may still scroll up and down under a finger, the
// picture is never selected or dragged out as an image
.c-ref-circles__item_reorderable
  touch-action: pan-y
  user-select: none

// the neighbours make room with a short glide; the circle in the hand follows the pointer without one, and nothing glides at rest
// (the new order lands in the layout while the shifts go back to 0: a glide there would play the move twice)
.c-ref-circles_dragging .c-ref-circles__item
  cursor: grabbing
  &:not(.c-ref-circles__item_held)
    +transition(translate)

.c-ref-circles_dragging .c-ref-circles__circle
  cursor: grabbing

// the circle in the hand lies above all, the hovered one too
.c-ref-circles__item_held
  &:focus-within
    z-index: var(--c-ref-circles-z)
  +can-hover
    &:hover
      z-index: var(--c-ref-circles-z)

// the card's main (the viewer's history) wears a near-white ring (icon-ink(1), a little under the focus ring's white); so does the circle aimed
// at the base while it aims (the dragged circle itself, no new element); the base itself wears the surface's ring like the rest
.c-ref-circles__item_base,
.c-ref-circles__item_aimed
  outline-color: icon-ink(1)

// the viewer's open version, when it is not the main: a quieter ring than the main's
.c-ref-circles__item_open
  outline-color: icon-ink(3)

.c-ref-circles__item_muted .c-ref-circles__picture
  opacity: .4

.c-ref-circles__circle
  position: absolute
  inset: 0
  display: grid
  place-items: center
  padding: 0
  border-radius: 50%
  corner-shape: round
  overflow: hidden
  background: var(--control)
  cursor: pointer
  &:focus-visible
    +focus-ring

.c-ref-circles__circle_plain
  cursor: default

// pinned to the circle's box: the picture's own aspect ratio must not stretch the circle into an oval
.c-ref-circles__picture
  position: absolute
  inset: 0
  width: 100%
  height: 100%
  object-fit: cover
  border-radius: inherit
  corner-shape: round
  display: block

.c-ref-circles__none
  +tone(3, icon)

// a frame that is gone (trash, erased): the image icon fades
.c-ref-circles__none_gone
  opacity: .4

// the mask's own glyph where this page holds no picture of it: white above, black below (the base lies over its left side, so a left / right split
// would show a sliver of one half)
.c-ref-circles__glyph
  position: absolute
  inset: 0
  background: accent()
  &::after
    content: ''
    position: absolute
    inset: 50% 0 0
    background: exception(mask-black)

// the mask, picture or glyph, wears a hairline of its own so it never reads as an empty ghost on the panel
.c-ref-circles__item_mask .c-ref-circles__circle::after
  content: ''
  position: absolute
  inset: 0
  border: size(hairline) solid var(--line)
  border-radius: inherit
  corner-shape: round
  pointer-events: none

.c-ref-circles__glyph_gone
  opacity: .4

// the history's cells of the card's own request: a waiting seed's place sits at the bottom under the queue icon; a drawing one's veil
// covers the picture from the top down to the level reached, and its percent stands in the centre
.c-ref-circles__place
  position: absolute
  inset: auto 0 space(1)
  text-align: center
  +text(label)
  font-variant-numeric: tabular-nums

.c-ref-circles__veil
  position: absolute
  inset: 0 0 auto
  height: var(--c-ref-circles-veil)
  background: shade()
  pointer-events: none

.c-ref-circles__percent
  position: relative
  +text(small-value)
  font-variant-numeric: tabular-nums

// until its picture comes a work in progress breathes, as the gallery's tile of a job does
.c-ref-circles__circle_pulse
  --tile-pulse-to: var(--control-hover)
  +animate(c-tile-pulse, pulse, infinite)

// the share of a work in progress: a conic fill from twelve o'clock, cut to a ring `ref-ring` wide over the item's outline (it replaces
// the ring's colour while the work goes)
.c-ref-circles__progress
  position: absolute
  inset: -(size(ref-ring))
  border-radius: 50%
  corner-shape: round
  --fill: conic-gradient(#{icon-ink(1)} var(--c-ref-circles-done), transparent 0)
  background: var(--fill)
  mask-image: radial-gradient(farthest-side, transparent calc(100% - #{size(ref-ring)}), black calc(100% - #{size(ref-ring)} + .5px))
  pointer-events: none

// the remove badge (`c-remove-badge`, the block draws it) on the circle's top-right edge, above the next circle; it carries the ring of the
// surface under the stack. It shows under the pointer or focus only; a touch screen draws none
.c-ref-circles__remove
  position: absolute
  top: var(--c-ref-circles-badge)
  right: var(--c-ref-circles-badge)
  z-index: 1
  +can-hover
    opacity: 0
    pointer-events: none
    .c-ref-circles__item:hover &,
    .c-ref-circles__item:focus-within &
      opacity: 1
      pointer-events: auto
</style>
