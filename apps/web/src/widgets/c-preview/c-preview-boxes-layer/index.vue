<script setup lang="ts">
import { computed, ref } from 'vue';

import { CROP_HANDLES, trackPress } from '../../../shared/lib/index.ts';
import { pressListener } from '../../../shared/ui/index.ts';
import { drawnPlace, draggedPlace, grabAt } from '../area-boxes.ts';
import CPreviewBoxCard from '../c-preview-box-card/index.vue';

import type { LayoutBox } from '@onart/contracts';
import type { CropGrip, Point } from '../../../shared/lib/index.ts';
import type { Size } from '../../../shared/ui/index.ts';
import type { BoxPlace } from '../area-boxes.ts';
import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-boxes-layer :area :size :scale :to-image :sheet />` — the layout boxes in the viewer's `overlay` slot, in the picture's own box so
 * they zoom and pan with it: each box a rectangle with its number and its first words on a label above its corner, the selected one with the
 * eight handles, and the card of the box being written beside it (`c-preview-box-card`; with `sheet`, on the phone, a sheet at the screen's foot).
 * The lines, handles and labels keep their size on the screen at any zoom. The boxes are the mode's (`area.boxes`); this layer only draws them and
 * takes the presses of the boxes tool: a drag on the empty picture draws a box, a drag from a box's handle or edge resizes it, from its inside moves
 * it, and a press that does not move opens its card. The owner passes the stage's `tool` events to `pointer(phase, event)`.
 */
const props = defineProps<{
  area: AreaMode;
  /** The frame's pixel size. */
  size: Size;
  /** The picture's zoom (CSS px per frame px). */
  scale: number;
  /** The frame's pixel under a mouse event (the slot's `toImage`). */
  toImage: (event: MouseEvent) => Point | undefined;
  /** The card is a sheet at the screen's foot (the phone), not a card by the box. */
  sheet?: boolean;
}>();

const { boxes } = props.area;

/** How far from a handle or an edge a press still takes it, in screen px: a mouse's, then a finger's. */
const MOUSE_REACH = 10;
const FINGER_REACH = 24;
/** The smallest box a drag draws, in screen px on a side. */
const SMALLEST = 12;

let press: ReturnType<typeof trackPress> | undefined;
/** The box being drawn, until the press lets go. */
const drawing = ref<BoxPlace | undefined>(undefined);

/** One rectangle the layer draws: a box at its place in the list, or (`index` -1) the one being drawn, which has no words yet. */
interface Shown {
  box: BoxPlace & Partial<LayoutBox>;
  index: number;
  /** The box's number as the person counts it, from 1; the box being drawn has none (it is not in the list yet). */
  number: number;
}

/** What the layer draws: the boxes in their order, and the one being drawn after them. */
const items = computed<Shown[]>(() => [
  ...boxes.list.value.map((box, index) => ({ box, index, number: index + 1 })),
  ...(drawing.value === undefined ? [] : [{ box: drawing.value, index: -1, number: 0 }]),
]);
/** The length of one screen pixel in the picture's: the box lines keep their width at every zoom. */
const unit = computed(() => String(1 / props.scale));

/** A box's share of the picture, as a percent. */
const pct = (value: number): string => `${String(value * 100)}%`;

/** Which side of box `box` its card stands on and which edge it lines up with: toward where the picture has room. */
const cardSide = (box: BoxPlace): { left: boolean; bottom: boolean } => ({
  left: box.x + box.w / 2 > 0.5,
  bottom: box.y + box.h / 2 > 0.5,
});

/** Starts drawing a box from `origin`: the rectangle follows the pointer, and a release makes the box. */
function draw(event: PointerEvent, origin: Point): void {
  press = trackPress(event, {
    onMove: (move) => {
      const to = props.toImage(move);
      if (to !== undefined) {
        drawing.value = drawnPlace(origin, to, props.size, SMALLEST / props.scale);
      }
    },
    onEnd: ({ how }) => {
      press = undefined;
      const made = drawing.value;
      drawing.value = undefined;
      if (how === 'up' && made !== undefined) {
        boxes.add(made);
      }
    },
  });
}

/** Follows a press that took box `index` by `grip`: a drag moves or resizes it, a release in place opens its card, a call-off puts it back. */
function drag(event: PointerEvent, origin: Point, index: number, grip: CropGrip): void {
  const start = boxes.list.value[index];
  if (start === undefined) {
    return;
  }
  boxes.selected.value = index;
  press = trackPress(event, {
    onMove: (move) => {
      const to = props.toImage(move);
      if (to !== undefined) {
        boxes.place(
          index,
          draggedPlace(start, grip, { dx: to.x - origin.x, dy: to.y - origin.y }, props.size),
        );
      }
    },
    onEnd: ({ how, moved }) => {
      press = undefined;
      if (how !== 'up') {
        boxes.place(index, start);
      } else if (!moved) {
        boxes.show(index);
      }
    },
  });
}

/** A press the boxes tool owns: it closes the card being written, then grabs the box under it or draws a new one. */
function down(event: PointerEvent): void {
  const origin = props.toImage(event);
  if (origin === undefined) {
    return;
  }
  boxes.close();
  press?.cancel();
  const reach = (event.pointerType === 'touch' ? FINGER_REACH : MOUSE_REACH) / props.scale;
  const grab = grabAt(boxes.list.value, origin, reach, props.size);
  if (grab === undefined) {
    boxes.selected.value = null;
    draw(event, origin);
  } else {
    drag(event, origin, grab.index, grab.grip);
  }
}

/** The stage's `tool` event: a press begins a drag, a pinch drops it; a hover or a leave has nothing to show. */
const pointer = pressListener(down, () => press?.cancel());

defineExpose({
  pointer,
  /** A drag is in progress. */
  get drawing(): boolean {
    return press !== undefined;
  },
});
</script>

<template>
  <div
    class="c-preview-boxes-layer"
    :style="{ '--unit': unit, '--scale': String(scale) }"
    data-testid="boxes-layer"
  >
    <div
      v-for="{ box, index, number } in items"
      :key="index"
      class="c-preview-boxes-layer__box"
      :class="[
        box.kind === 'object' ? 'c-preview-boxes-layer__box_object' : '',
        {
          'c-preview-boxes-layer__box_selected': boxes.selected.value === index,
          'c-preview-boxes-layer__box_drawing': index < 0,
        },
      ]"
      :style="{ '--x': pct(box.x), '--y': pct(box.y), '--w': pct(box.w), '--h': pct(box.h) }"
      :data-testid="index < 0 ? undefined : `box-${String(number)}`"
    >
      <span v-if="index >= 0" class="c-preview-boxes-layer__label">
        <b class="c-preview-boxes-layer__number">{{ number }}</b>
        <span
          v-if="box.words !== undefined && box.words !== ''"
          class="c-preview-boxes-layer__words"
        >
          <span class="c-preview-boxes-layer__text">{{ box.words }}</span>
        </span>
      </span>
      <template v-if="boxes.selected.value === index">
        <span
          v-for="handle in CROP_HANDLES"
          :key="handle"
          class="c-preview-boxes-layer__handle"
          :class="`c-preview-boxes-layer__handle_${handle}`"
        />
      </template>
      <teleport v-if="boxes.open.value === index" to="body" :disabled="!sheet">
        <div
          class="c-preview-boxes-layer__card"
          :class="{
            'c-preview-boxes-layer__card_sheet': sheet,
            'c-preview-boxes-layer__card_left': !sheet && cardSide(box).left,
            'c-preview-boxes-layer__card_bottom': !sheet && cardSide(box).bottom,
          }"
        >
          <c-preview-box-card :boxes="boxes" :index="index" :sheet="sheet" />
        </div>
      </teleport>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the root has no box of its own: its children are placed in percent of the picture and take no pointer (the stage's view does); the card is
// the one thing that does, and the stage never hears a press on it
.c-preview-boxes-layer
  position: absolute
  inset: 0
  pointer-events: none
  --screen-px: calc(#{size(ring)} * var(--unit))
  --handle: calc(#{size(crop-handle)} * var(--unit))

.c-preview-boxes-layer__box
  --tone: #{workspace-tone(ws-blue)}
  position: absolute
  top: var(--y)
  left: var(--x)
  width: var(--w)
  height: var(--h)
  box-shadow: 0 0 0 var(--screen-px) var(--tone)

// the kind is told by the tone, the workspace palette's as the chosen mock draws it: the words to write blue, the thing described orange
// (grey would read as disabled, the warning's orange as a fault); the selected and the drawn box are white
.c-preview-boxes-layer__box_object
  --tone: #{workspace-tone(ws-orange)}

.c-preview-boxes-layer__box_selected,
.c-preview-boxes-layer__box_drawing
  --tone: #{icon-ink(1)}

// the label sits on the box's top edge, outside it: the number and the first words, cut where they run past a width, drawn at its own screen size
.c-preview-boxes-layer__label
  position: absolute
  bottom: 100%
  left: 0
  display: flex
  align-items: center
  gap: space(1)
  // the label's own px are screen px (it is drawn at 1 / scale), so the box's width on the screen is its percent times the scale: the words are cut there
  --label-max: calc(100% * var(--scale))
  max-width: var(--label-max)
  transform: scale(var(--unit))
  transform-origin: bottom left
  pointer-events: none

.c-preview-boxes-layer__number
  +chip
  background: var(--tone)
  color: on-light()
  font-variant-numeric: tabular-nums

.c-preview-boxes-layer__words
  +chip
  flex: 0 1 auto
  min-width: 0
  background: scrim()

.c-preview-boxes-layer__text
  +truncate

// a handle stands on a corner or a side's middle, the same size on the screen at any zoom
.c-preview-boxes-layer__handle
  +layer-handle

.c-preview-boxes-layer__handle_nw,
.c-preview-boxes-layer__handle_n,
.c-preview-boxes-layer__handle_ne
  top: 0
  --shift-y: -50%

.c-preview-boxes-layer__handle_sw,
.c-preview-boxes-layer__handle_s,
.c-preview-boxes-layer__handle_se
  top: 100%
  --shift-y: -50%

.c-preview-boxes-layer__handle_w,
.c-preview-boxes-layer__handle_e
  top: 50%
  --shift-y: -50%

.c-preview-boxes-layer__handle_nw,
.c-preview-boxes-layer__handle_w,
.c-preview-boxes-layer__handle_sw
  left: 0
  --shift-x: -50%

.c-preview-boxes-layer__handle_ne,
.c-preview-boxes-layer__handle_e,
.c-preview-boxes-layer__handle_se
  left: 100%
  --shift-x: -50%

.c-preview-boxes-layer__handle_n,
.c-preview-boxes-layer__handle_s
  left: 50%
  --shift-x: -50%

// the card stands beside the box (in it, so it follows the box) on the side that has room, lined up with its top or its bottom edge, drawn at its
// own screen size
.c-preview-boxes-layer__card
  --shift-x: #{space(3)}
  --shift-y: 0px
  --card-x: 100%
  --card-y: 0%
  position: absolute
  top: var(--card-y)
  left: var(--card-x)
  z-index: z(menu)
  transform: scale(var(--unit)) translate(var(--shift-x), var(--shift-y))
  transform-origin: top left
  pointer-events: auto

// to the left of the box: the card's own width back, less the gap
.c-preview-boxes-layer__card_left
  --shift-x: calc(-100% - #{space(3)})
  --card-x: 0%

// lined up with the box's bottom edge: the card's own height up
.c-preview-boxes-layer__card_bottom
  --shift-y: -100%
  --card-y: 100%

// on the phone the card is a sheet of its own at the screen's foot (the card sets it), so its holder has no box
.c-preview-boxes-layer__card_sheet
  display: contents
</style>
