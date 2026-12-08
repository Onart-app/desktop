<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import {
  trackPress,
  CROP_HANDLES,
  dragFrame,
  gripAt,
  isMoved,
  isUntouched,
  keepsCropRatio,
  marginsOf,
  movePicture,
  placedBox,
  scalePicture,
} from '../../../shared/lib/index.ts';
import { pressListener } from '../../../shared/ui/index.ts';

import type { CropGrip, CropRect, CropState, Point } from '../../../shared/lib/index.ts';
import type { Size, ToolPhase } from '../../../shared/ui/index.ts';

/**
 * `<c-preview-crop-layer :state :size :scale :to-image :src :grow @update:state @blocked />` — the crop tool's frame in the viewer's
 * `overlay` slot (the desktop stage's and the phone's), in the picture's own pixels so it zooms and pans with the picture. The frame is the
 * new picture (a thin border in a middle grey, a faint shadow, L corner handles drawn from the border and short side handles that keep
 * their size on the screen at any zoom); what the picture leaves outside it is darkened and its size said outside the frame («−N px»), what
 * the frame passes the picture by is a checkerboard margin («+N px»). A press on a handle drags that edge or corner (Shift keeps the shape),
 * a press inside the frame moves the picture under it (the frame stays), the handle inside the frame's corner (shown while the pointer is
 * in the frame, always on a finger) scales the picture about the frame's centre. Once the picture is moved or scaled the layer draws it
 * itself (`src`) over a plate that hides the stage's. It holds no state of its own: `state` is the owner's, and a drag tells the new one in
 * `update:state`. Without `grow` the frame stops at the picture's edge, and a drag that wanted to pass it says so in `blocked` when it ends.
 * The owner passes the stage's `tool` events to `pointer(phase, event)`; a press within reach of a handle, a side or the frame follows the
 * pointer to its end (`trackPress`), and an end other than the release puts the state back.
 */
const props = defineProps<{
  /** The frame and the picture's place under it, in px of the new picture. */
  state: CropState;
  /** The picture's own pixel size. */
  size: Size;
  /** The picture's zoom (CSS px per picture px): the handles and the line keep their size on the screen. */
  scale: number;
  /** The picture's pixel under a mouse event (the slot's `toImage`). */
  toImage: (event: MouseEvent) => Point | undefined;
  /** The picture's file, drawn once it is moved or scaled, or a margin shows. */
  src: string;
  /** A model draws a margin: the frame may pass the picture's edge. */
  grow: boolean;
  /** A finger: the scale handle is always shown, the reach is a touch target. */
  touch?: boolean;
}>();

const emit = defineEmits<{
  'update:state': [state: CropState];
  /** An edge was dragged past the picture where no model draws a margin; it stopped at the edge. */
  blocked: [];
}>();

/** How far from a handle a mouse press still takes it, in screen px (a 28 px hit area). */
const MOUSE_REACH = 14;
/** The same for a finger. */
const FINGER_REACH = 28;
/** How far the scale handle stands from the frame's bottom right corner, in screen px. */
const SCALE_INSET = 40;

/** What is under the pointer or held: a grip of the frame, or the picture's scale handle. */
type Hot = CropGrip | 'scale';

const hot = ref<Hot | undefined>(undefined);
const dragging = ref<Hot | undefined>(undefined);
let press: ReturnType<typeof trackPress> | undefined;

const untouched = computed(() => isUntouched(props.state, props.size));
const moved = computed(() => isMoved(props.state));
const placed = computed(() => placedBox(props.state, props.size));
const margins = computed(() => marginsOf(props.state, props.size));
/** The side labels: the side, its signed size and the point of the frame's side it stands off. */
const labels = computed(() => {
  const { frame } = props.state;
  const at = {
    top: { x: frame.left + frame.width / 2, y: frame.top },
    right: { x: frame.left + frame.width, y: frame.top + frame.height / 2 },
    bottom: { x: frame.left + frame.width / 2, y: frame.top + frame.height },
    left: { x: frame.left, y: frame.top + frame.height / 2 },
  };
  return (['top', 'right', 'bottom', 'left'] as const)
    .map((side) => ({ side, value: margins.value[side], ...at[side] }))
    .filter((label) => label.value !== 0);
});
/** The scale handle's place in the picture's px: inside the frame, off its bottom right corner. */
const scaleAt = computed(() => {
  const { frame } = props.state;
  const inset = SCALE_INSET / props.scale;
  return {
    x: frame.left + frame.width - Math.min(inset, frame.width / 2),
    y: frame.top + frame.height - Math.min(inset, frame.height / 2),
  };
});

const reachOf = (event: PointerEvent): number =>
  (event.pointerType === 'touch' ? FINGER_REACH : MOUSE_REACH) / props.scale;

/** What a point of the picture hits: the scale handle first, else a grip of the frame. */
function hit(point: Point, reach: number): Hot | undefined {
  const at = scaleAt.value;
  if (Math.hypot(point.x - at.x, point.y - at.y) <= reach) {
    return 'scale';
  }
  return gripAt(props.state.frame, point, reach);
}

const sameRect = (a: CropRect, b: CropRect): boolean =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/** The state a press at `origin` becomes with the pointer at `at`, by what it took; `free` lets an edge pass the picture (what the drag wanted). */
function nextOf(
  start: CropState,
  taken: Hot,
  drag: { origin: Point; at: Point; shift: boolean },
  free = false,
): CropState {
  const { origin, at } = drag;
  const view = { size: props.size, grow: props.grow || free };
  const by = { dx: at.x - origin.x, dy: at.y - origin.y };
  if (taken === 'move') {
    return movePicture(start, view, by);
  }
  if (taken === 'scale') {
    const { frame } = start;
    const centre = { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
    const from = Math.hypot(origin.x - centre.x, origin.y - centre.y);
    const now = Math.hypot(at.x - centre.x, at.y - centre.y);
    return from > 0 ? scalePicture(start, view, now / from) : start;
  }
  return dragFrame(start, taken, { ...by, keepRatio: drag.shift }, view);
}

/** A press the layer owns: the state follows the pointer by what it took, from the press point. */
function down(event: PointerEvent): void {
  const origin = props.toImage(event);
  if (origin === undefined) {
    return;
  }
  const taken = hit(origin, reachOf(event));
  if (taken === undefined) {
    return;
  }
  press?.cancel();
  const start = props.state;
  let stopped = false;
  dragging.value = taken;
  press = trackPress(event, {
    onMove: (move) => {
      const at = props.toImage(move);
      if (at === undefined) {
        return;
      }
      const drag = { origin, at, shift: keepsCropRatio(move) };
      const next = nextOf(start, taken, drag);
      // an edge that wanted past the picture where no model draws: it stopped, and the end says why
      if (!props.grow && taken !== 'move' && taken !== 'scale') {
        stopped = !sameRect(nextOf(start, taken, drag, true).frame, next.frame);
      }
      emit('update:state', next);
    },
    onEnd: ({ how }) => {
      press = undefined;
      dragging.value = undefined;
      if (how !== 'up') {
        emit('update:state', start);
      } else if (stopped) {
        emit('blocked');
      }
    },
  });
}

/** The stage's `tool` event: a press begins a drag, a pinch drops it, a mouse over the frame lights what a press would take. */
const begin = pressListener(down, () => press?.cancel());
function pointer(phase: ToolPhase, event: PointerEvent): void {
  if (phase === 'hover') {
    const at = props.toImage(event);
    hot.value = at === undefined ? undefined : hit(at, reachOf(event));
  } else if (phase === 'leave') {
    hot.value = undefined;
  } else {
    begin(phase, event);
  }
}

defineExpose({
  pointer,
  /** Drops a drag in progress (the state goes back to where the press found it). */
  cancel: (): void => {
    press?.cancel();
  },
  /** A drag is in progress. */
  get drawing(): boolean {
    return press !== undefined;
  },
});

const px = (value: number): string => `${String(value)}px`;

/** The custom properties the layer's frame, picture and hole are drawn with, all in px of the new picture. */
const layout = computed(() => ({
  unit: String(1 / props.scale),
  holeLeft: px(props.state.frame.left - placed.value.left),
  holeTop: px(props.state.frame.top - placed.value.top),
  spread: px(placed.value.width + placed.value.height),
}));
/** «+64px» or «−128px»: units Latin and tight to the number. */
const signed = (value: number): string => `${value > 0 ? '+' : '−'}${String(Math.abs(value))}px`;
const lit = (grip: Hot): boolean => (dragging.value ?? hot.value) === grip;
/** The frame or one of its handles is under the pointer or held. */
const active = computed(() => (dragging.value ?? hot.value) !== undefined);
const showScale = computed(() => props.touch === true || active.value);
</script>

<template>
  <div
    class="c-preview-crop-layer"
    :class="{ 'c-preview-crop-layer_active': active }"
    :style="{
      '--unit': layout.unit,
      '--crop-l': px(state.frame.left),
      '--crop-t': px(state.frame.top),
      '--crop-w': px(state.frame.width),
      '--crop-h': px(state.frame.height),
      '--pic-l': px(placed.left),
      '--pic-t': px(placed.top),
      '--pic-w': px(placed.width),
      '--pic-h': px(placed.height),
      '--hole-l': layout.holeLeft,
      '--hole-t': layout.holeTop,
      '--spread': layout.spread,
    }"
    data-testid="crop-layer"
  >
    <!-- the stage's own picture stays under it until the picture moves; then this plate hides it and the layer draws the picture itself -->
    <div v-if="moved" class="c-preview-crop-layer__plate" data-testid="crop-plate" />
    <template v-if="!untouched">
      <div class="c-preview-crop-layer__canvas" data-testid="crop-canvas" />
      <img class="c-preview-crop-layer__picture" :src="src" alt="" draggable="false" />
    </template>
    <div class="c-preview-crop-layer__dim">
      <div class="c-preview-crop-layer__hole" />
    </div>
    <div class="c-preview-crop-layer__box" data-testid="crop-rect">
      <span
        v-for="handle in CROP_HANDLES"
        :key="handle"
        class="c-preview-crop-layer__handle"
        :class="[
          `c-preview-crop-layer__handle_${handle}`,
          { 'c-preview-crop-layer__handle_lit': lit(handle) },
        ]"
      />
    </div>
    <span
      v-if="showScale"
      class="c-preview-crop-layer__scale"
      :class="{ 'c-preview-crop-layer__scale_lit': lit('scale') }"
      :style="{ '--at-x': px(scaleAt.x), '--at-y': px(scaleAt.y) }"
      :title="w().web.widgets.cPreview.crop.scaleHandle"
      data-testid="crop-scale-handle"
    />
    <span
      v-for="label in labels"
      :key="label.side"
      class="c-preview-crop-layer__label"
      :class="`c-preview-crop-layer__label_${label.side}`"
      :style="{ '--at-x': px(label.x), '--at-y': px(label.y) }"
      :data-testid="`crop-margin-${label.side}`"
      >{{ signed(label.value) }}</span
    >
  </div>
</template>

<style lang="sass" scoped>
// the root has no box of its own: its children are placed in the picture's px and take no pointer (the stage's view does)
.c-preview-crop-layer
  position: absolute
  inset: 0
  pointer-events: none
  --screen-px: calc(#{size(hairline)} * var(--unit))
  --handle: calc(#{size(crop-handle)} * var(--unit))
  --edge: #{icon-ink(3)}
  --edge-lit: #{icon-ink(1)}
  // the stroke of the handles and the line: 3 screen px; a corner arm is 16, a side's bar 22; a ring 14, a glow 10
  --stroke: calc(3px * var(--unit))
  --half: calc(var(--stroke) / -2)
  --arm: calc(16px * var(--unit))
  --bar: calc(22px * var(--unit))
  --ring: calc(14px * var(--unit))
  --glow: calc(10px * var(--unit))

.c-preview-crop-layer_active
  --edge: #{icon-ink(2)}

// hides the stage's picture where the layer draws its own
.c-preview-crop-layer__plate
  position: absolute
  top: 0
  left: 0
  width: var(--picture-w)
  height: var(--picture-h)
  background: surface(gallery)

// the new canvas: a checkerboard of the same screen-size cells whatever the zoom, under the picture
.c-preview-crop-layer__canvas
  --cell: calc(#{size(checker-cell)} * 2 * var(--unit))
  position: absolute
  top: var(--crop-t)
  left: var(--crop-l)
  width: var(--crop-w)
  height: var(--crop-h)
  background-color: level(1)
  background-image: repeating-conic-gradient(level(2) 0 25%, transparent 0 50%)
  background-size: var(--cell) var(--cell)

.c-preview-crop-layer__picture
  position: absolute
  top: var(--pic-t)
  left: var(--pic-l)
  width: var(--pic-w)
  height: var(--pic-h)
  max-width: none
  user-select: none

// what the frame leaves of the picture: the picture's box clips one big shadow cast by the frame's hole, so no seam shows between bands
.c-preview-crop-layer__dim
  position: absolute
  top: var(--pic-t)
  left: var(--pic-l)
  width: var(--pic-w)
  height: var(--pic-h)
  overflow: hidden

.c-preview-crop-layer__hole
  position: absolute
  top: var(--hole-t)
  left: var(--hole-l)
  width: var(--crop-w)
  height: var(--crop-h)
  box-shadow: 0 0 0 var(--spread) shade()

// the frame's line: one screen px in the mid grey (a step lighter under the pointer), a faint shadow round it so it reads on any picture
.c-preview-crop-layer__box
  position: absolute
  top: var(--crop-t)
  left: var(--crop-l)
  width: var(--crop-w)
  height: var(--crop-h)
  box-shadow: 0 0 0 var(--screen-px) var(--edge), 0 0 var(--glow) 0 shade()

// a handle is drawn from the border: a corner is an L of two arms, a side a short bar, both centred on the line
.c-preview-crop-layer__handle
  --shift-x: 0
  --shift-y: 0
  position: absolute
  transform: translate(var(--shift-x), var(--shift-y))
  color: var(--edge)
  &_lit
    color: var(--edge-lit)

.c-preview-crop-layer__handle_nw,
.c-preview-crop-layer__handle_ne,
.c-preview-crop-layer__handle_se,
.c-preview-crop-layer__handle_sw
  width: var(--arm)
  height: var(--arm)
  border: 0 solid currentColor

.c-preview-crop-layer__handle_nw
  top: var(--half)
  left: var(--half)
  border-width: var(--stroke) 0 0 var(--stroke)

.c-preview-crop-layer__handle_ne
  top: var(--half)
  right: var(--half)
  border-width: var(--stroke) var(--stroke) 0 0

.c-preview-crop-layer__handle_se
  bottom: var(--half)
  right: var(--half)
  border-width: 0 var(--stroke) var(--stroke) 0

.c-preview-crop-layer__handle_sw
  bottom: var(--half)
  left: var(--half)
  border-width: 0 0 var(--stroke) var(--stroke)

.c-preview-crop-layer__handle_n,
.c-preview-crop-layer__handle_s
  left: 50%
  width: var(--bar)
  height: var(--stroke)
  background: currentColor
  --shift-x: -50%

.c-preview-crop-layer__handle_e,
.c-preview-crop-layer__handle_w
  top: 50%
  width: var(--stroke)
  height: var(--bar)
  background: currentColor
  --shift-y: -50%

.c-preview-crop-layer__handle_n
  top: var(--half)

.c-preview-crop-layer__handle_s
  bottom: var(--half)

.c-preview-crop-layer__handle_w
  left: var(--half)

.c-preview-crop-layer__handle_e
  right: var(--half)

// the picture's scale handle: a ring inside the frame's bottom right corner
.c-preview-crop-layer__scale
  position: absolute
  top: var(--at-y)
  left: var(--at-x)
  width: var(--ring)
  height: var(--ring)
  transform: translate(-50%, -50%)
  border: var(--stroke) solid var(--edge)
  border-radius: 50%
  box-shadow: 0 0 var(--glow) 0 shade()
  &_lit
    border-color: var(--edge-lit)

// the sizes stand outside the frame, always: «+N px» of a margin and «−N px» of a cut, at the middle of their side. The label is drawn at its
// natural size and scaled back to the screen's, so its tokens read as everywhere else
.c-preview-crop-layer__label
  --tx: -50%
  --ty: -50%
  --gap: 10px
  position: absolute
  top: var(--at-y)
  left: var(--at-x)
  white-space: nowrap
  font-variant-numeric: tabular-nums
  transform-origin: 0 0
  transform: scale(var(--unit)) translate(var(--tx), var(--ty))
  +mode-pill
  +text(small-value)

.c-preview-crop-layer__label_top
  --ty: calc(-100% - var(--gap))

.c-preview-crop-layer__label_bottom
  --ty: var(--gap)

.c-preview-crop-layer__label_left
  --tx: calc(-100% - var(--gap))

.c-preview-crop-layer__label_right
  --tx: var(--gap)
</style>
