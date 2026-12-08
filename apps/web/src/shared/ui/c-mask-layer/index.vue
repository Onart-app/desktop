<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { clamp, drawsLine, noteKeyUsed, sizesBrush, trackPress } from '../../lib/index.ts';
import { canvasSurfaces } from './canvas-surface.ts';
import { MaskModel } from './mask-model.ts';
import { BRUSH_MAX, BRUSH_MIN, byKind, MASK_KINDS } from './mask-ops.ts';
import { useAnts } from './use-ants.ts';

import type { Press } from '../../lib/index.ts';
import type { ToolPhase } from '../c-image-stage/tool-route.ts';
import type { Point, Size } from '../c-image-stage/zoom.ts';
import type { MaskStep } from './mask-model.ts';
import type { MaskKind, MaskTool, Stroke } from './mask-ops.ts';
import type { MaskSurfaces } from './mask-surface.ts';

/**
 * `<c-mask-layer :size :tool :brush :scale :to-image :initial />` — the inpainting mask drawn over a picture, in the stage's `overlay`
 * slot (so it zooms and pans with the picture). The mask is a list of strokes and clears replayed onto a canvas of the frame's `size`
 * (`MaskModel`): undo and redo walk that list, 100 steps back at most. The painted area shows as two-tone stripes (`+mask-stripes`),
 * the same width on the screen at any zoom (`scale` is the picture's), and its outline as marching ants (`useAnts`: traced once per
 * committed step when idle, hidden from a stroke's press until the trace after it lands, and still under reduced motion); a two-tone ring with a centre point follows a
 * mouse at the brush's size, with a «+» in its centre while the tool paints and a «−» while it erases.
 * `brush` is the tip's diameter in px of the frame (`BRUSH_MIN`..`BRUSH_MAX`, `defaultBrush`), `tool` the brush or the eraser.
 * Ctrl (Cmd) held on a press makes a vertical drag set the tip (down grows it, up shrinks it, by the drag's length in frame px; the
 * ring stays at the press with the size on a pill) and paints nothing: the new size is told in `update:brush`, the owner passes it
 * back as `brush`. Shift held on a press paints a straight stroke from the last point of the newest step (`lastPoint`), of the tool
 * and tip in hand, and a drag goes on freehand from there; with no such point it is a plain press. `initial`
 * is a stored mask (a PNG whose red channel says what changes) that becomes the first layer. The owner passes the stage's `tool`
 * events to `pointer(phase, event)` and reads where an event landed in the frame with `toImage` (the stage's own, from its
 * `overlay` slot). `shown: false` hides the layer without losing it (leaving the mode keeps the strokes). The surfaces are the seam to
 * the canvas; tests give a fake. The block places nothing: its canvas fills the stage's overlay box.
 *
 * It tells each committed step in `step` (its kind, how many are in force, whether the bound folded one into the base).
 *
 * Exposes: `pointer(phase, event)`, `undo()`, `redo()`, `seek(count)` (to `count` steps in force as undo and redo go, adding none),
 * `clear()` («Очистити», itself a step), `cancel()` (a stroke being drawn is dropped), `png()` (the export: opaque black, white where
 * painted, the frame's size; `undefined` if it cannot be made), `paint(stroke)` (a whole stroke from code), and the live flags
 * `empty`, `canUndo`, `canRedo`, `drawing`, `steps` (how many are in force) and `lastPoint`.
 */
const props = withDefaults(
  defineProps<{
    /** The frame's pixel size: the canvas and the mask have it. A new size starts a new mask. */
    size: Size;
    tool: MaskTool;
    /** The kind of area the brush paints. */
    kind?: MaskKind;
    /** The tip's diameter, px of the frame. */
    brush: number;
    /** The picture's zoom (CSS px per frame px): the stripes and the lines keep their width on the screen. */
    scale?: number;
    /** The frame's pixel under a mouse event (the stage's `toImage`). */
    toImage: (event: MouseEvent) => Point | undefined;
    /** A stored mask to start from: its URL. */
    initial?: string | undefined;
    /** Hides the layer, keeping the strokes. */
    shown?: boolean;
    /** The owner's hand is in force: no ring and no native cursor of the layer's own (the stage shows the hand), the strokes stay. */
    hand?: boolean;
    surfaces?: MaskSurfaces | undefined;
    testid?: string;
  }>(),
  {
    kind: 'edit',
    scale: 1,
    initial: undefined,
    shown: true,
    hand: false,
    surfaces: () => canvasSurfaces,
    testid: 'mask',
  },
);

const emit = defineEmits<{
  /** The tip changed by a Ctrl drag: the new diameter, whole px of the frame. */
  'update:brush': [size: number];
  /** A new step was committed (a stroke, a line, an erase, a clear; not an undo, a redo or a seek): the owner's journal records it. */
  step: [step: MaskStep];
}>();

/** The arm of the «+» or «−» in the ring's centre, screen px: it reads at the smallest tip and stays small at the largest. */
const SIGN_ARM = 11;

const screen = ref<HTMLCanvasElement | null>(null);
/** Counts every change of the model, so the flags below are read again. */
const revision = ref(0);
/** Where the ring stands, in px of the frame; none while no mouse is over the picture. */
const ring = ref<Point | undefined>(undefined);
/** A Ctrl drag in progress: the press point (frame px) and the tip's diameter as it is now, which the ring shows in place of `brush`. */
const sizing = ref<{ at: Point; size: number } | undefined>(undefined);
/** The last pointer seen was a mouse or a pen: the native cursor gives way to the ring. */
const fine = ref(false);
let model: MaskModel | undefined;
let press: Press | undefined;
let frame: number | undefined;

/** The model's flag `read` off it, read again after every change. */
function live<T>(read: (from: MaskModel) => T, none: T) {
  return computed(() => {
    void revision.value;
    return model === undefined ? none : read(model);
  });
}
const empty = live((from) => from.empty, true);
const canUndo = live((from) => from.canUndo, false);
const canRedo = live((from) => from.canRedo, false);
const drawing = live((from) => from.drawing, false);
const steps = live((from) => from.steps, 0);
const lastPoint = live((from) => from.lastPoint, undefined);
const painted = live(
  (from) => from.painted,
  byKind(() => false),
);

/** The outline of each kind's areas, each in its kind's own tone (the stripes'). */
const ants = byKind((kind) =>
  useAnts({
    trace: () => (model === undefined ? undefined : (step) => model?.trace(step, kind) ?? ''),
    drawing: () => model?.drawing === true,
  }),
);
/** Runs `act` on the outline of every kind. */
const eachAnts = (act: (one: ReturnType<typeof useAnts>) => void): void => {
  MASK_KINDS.forEach((kind) => {
    act(ants[kind]);
  });
};

// the outline of before a stroke would be stale: it hides from the press until the trace after the stroke lands; `pre`, so the
// release finds the trace the stroke asked for, and a stroke called off (no trace) shows the outline again
watch(drawing, (now) => {
  eachAnts((one) => {
    if (now) {
      one.hold();
    } else {
      one.release();
    }
  });
});

/** Draws the stripes once per frame, however many points arrived. */
function schedule(): void {
  frame ??= requestAnimationFrame(() => {
    frame = undefined;
    model?.render(props.scale);
  });
}

function changed(): void {
  revision.value += 1;
  schedule();
}

/** A fresh mask for the frame (and its stored start, if any). */
function build(): void {
  press?.cancel();
  eachAnts((one) => {
    one.reset();
  });
  model = new MaskModel(props.surfaces, props.size, screen.value ?? undefined, {
    changed,
    settled: () => {
      eachAnts((one) => {
        one.soon();
      });
    },
    stepped: (step) => {
      emit('step', step);
    },
  });
  changed();
  if (props.initial !== undefined) {
    void model.load(props.initial);
  }
}

onMounted(build);
watch(() => `${String(props.size.width)}x${String(props.size.height)}`, build);
watch(() => props.scale, schedule);
onBeforeUnmount(() => {
  press?.cancel();
  eachAnts((one) => {
    one.stop();
  });
  if (frame !== undefined) {
    cancelAnimationFrame(frame);
  }
});

/** The ring follows a mouse or a pen in the air; a finger has none (it would lie under the hand). */
function placeRing(event: PointerEvent): void {
  fine.value = event.pointerType !== 'touch';
  ring.value = fine.value ? props.toImage(event) : undefined;
}

/** Every point the pointer passed since the last move, ending at this one. */
function trail(event: PointerEvent): PointerEvent[] {
  const passed = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
  return passed.length > 0 ? passed : [event];
}

function follow(event: PointerEvent): void {
  placeRing(event);
  trail(event).forEach((one) => {
    const at = props.toImage(one);
    if (at !== undefined) {
      model?.extend(at);
    }
  });
}

/**
 * A finger held on the screen for a stroke makes the browser send a `contextmenu` (a long press): it is neither the viewer's menu nor a
 * right click that calls the stroke off, so it is eaten until the stroke ends. It stands before the press's own listeners (it is added
 * first), so the press never hears it. Answers the function that takes it away.
 */
function eatMenu(): () => void {
  const eat = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('contextmenu', eat, true);
  return () => {
    window.removeEventListener('contextmenu', eat, true);
  };
}

/** A press with Ctrl: no stroke; the drag's height sets the tip, and an end other than a release puts the old tip back. */
function resize(event: PointerEvent, at: Point): void {
  const from = props.brush;
  let size = from;
  let lastY = event.clientY;
  sizing.value = { at, size };
  noteKeyUsed('mask.size');
  press = trackPress(event, {
    immediate: true,
    onMove: (move) => {
      // each move is clamped on its own, so travel past an end is not banked and a reverse answers at once
      size = clamp(size + (move.clientY - lastY) / props.scale, BRUSH_MIN, BRUSH_MAX);
      lastY = move.clientY;
      sizing.value = { at, size };
      emit('update:brush', Math.round(size));
    },
    onEnd: ({ how }) => {
      press = undefined;
      sizing.value = undefined;
      ring.value = undefined;
      if (how !== 'up') {
        emit('update:brush', from);
      }
    },
  });
}

/** A press the tool owns: the stroke begins at once (a tap is a dot) and follows the pointer until it is released or called off. */
function down(event: PointerEvent): void {
  const start = props.toImage(event);
  if (start === undefined || model === undefined) {
    return;
  }
  press?.cancel();
  placeRing(event);
  if (sizesBrush(event)) {
    resize(event, start);
    return;
  }
  const from = drawsLine(event) ? model.lastPoint : undefined;
  if (from !== undefined) {
    noteKeyUsed('mask.line');
  }
  model.paints = props.kind;
  model.begin(props.tool, props.brush, start, from);
  const letMenuGo = event.pointerType === 'touch' ? eatMenu() : undefined;
  press = trackPress(event, {
    onMove: follow,
    onEnd: ({ how, moved }) => {
      press = undefined;
      letMenuGo?.();
      // a drag held the pointer captured, so no `leave` told whether it ended outside the view (or lost the capture): the ring
      // goes, and the next hover puts it back
      if (moved) {
        ring.value = undefined;
      }
      // only a release keeps the stroke: Esc, a right click, a lost pointer or a pinch call it off
      if (how === 'up') {
        model?.finish();
      } else {
        model?.cancel();
      }
    },
  });
}

/** The stage's `tool` event: a hover moves the ring, a leave takes it away, a press begins a stroke, a pinch drops it. */
function pointer(phase: ToolPhase, event: PointerEvent): void {
  if (phase === 'hover') {
    placeRing(event);
  } else if (phase === 'leave') {
    // the pointer is captured during a stroke and so "leaves": the ring stays with the stroke
    if (press === undefined) {
      ring.value = undefined;
    }
  } else if (phase === 'cancel') {
    press?.cancel();
  } else {
    down(event);
  }
}

defineExpose({
  pointer,
  /** «Скасувати». */
  undo: (): void => {
    model?.undo();
  },
  /** «Повернути». */
  redo: (): void => {
    model?.redo();
  },
  /** To `count` steps in force, as undo and redo go; no step is added. */
  seek: (count: number): void => {
    model?.seek(count);
  },
  /** «Очистити». */
  clear: (): void => {
    model?.clear();
  },
  /** Drops a stroke being drawn. */
  cancel: (): void => {
    press?.cancel();
  },
  /** The export for the engine: opaque black, white strokes, the frame's size. */
  png: (): Promise<Blob | undefined> => model?.png() ?? Promise.resolve(undefined),
  /** A whole stroke from code, as a step. */
  paint: (stroke: Stroke): void => {
    model?.paint(stroke);
  },
  /** A drop of the other kind's icon at the pointer of `event`: the connected area under it becomes `to`, its pixels kept; false where no area of the other kind is there. */
  retag: (event: Pick<MouseEvent, 'clientX' | 'clientY'>, to: MaskKind): boolean => {
    const at = props.toImage(event as MouseEvent);
    return at !== undefined && model?.retag(at, to) === true;
  },
  /** How many connected areas each kind holds. */
  areas: (): Readonly<Record<MaskKind, number>> => model?.areas() ?? byKind(() => 0),
  /** Which kinds of area are painted. */
  painted,
  /** Nothing is painted. */
  empty,
  canUndo,
  canRedo,
  /** A stroke is being drawn. */
  drawing,
  /** How many steps are in force. */
  steps,
  /** The last point of the newest step in force when it is a stroke (a Shift press draws a line from it). */
  lastPoint,
});

const px = (value: number): string => `${String(value)}px`;
/** The tip the ring shows: the one a Ctrl drag is setting, else the owner's. */
const tip = computed(() => sizing.value?.size ?? props.brush);
/** Where the ring stands: the press point of a Ctrl drag, else the pointer. */
const centre = computed(() => sizing.value?.at ?? ring.value);
/** The length of one screen pixel in the picture's, the unit the strokes' widths are drawn in. */
const unit = computed(() => String(1 / props.scale));
/** The size a Ctrl drag is setting, as the label beside the ring reads it. */
const sizeLabel = computed(() =>
  sizing.value === undefined ? '' : `${String(Math.round(sizing.value.size))} px`,
);
/** The tool in hand paints (a «+» in the ring) or erases (a «−»). */
const erases = computed(() => props.tool === 'eraser');
</script>

<template>
  <div
    v-show="shown"
    class="c-mask-layer"
    :class="{ 'c-mask-layer_bare': fine && !hand }"
    :style="{ '--unit': unit }"
    :data-testid="testid"
  >
    <canvas ref="screen" class="c-mask-layer__paint" aria-hidden="true" />
    <!-- the area's outline in frame px: a solid scrim line under a dashed accent one, 1 px each on the screen -->
    <svg
      class="c-mask-layer__ants"
      :class="{ 'c-mask-layer__ants_hidden': ants.edit.hidden.value }"
      :viewBox="`0 0 ${String(size.width)} ${String(size.height)}`"
      preserveAspectRatio="none"
      aria-hidden="true"
      :data-testid="`${testid}-ants`"
    >
      <template v-for="kind in MASK_KINDS" :key="kind">
        <path class="c-mask-layer__under" :d="ants[kind].path.value" />
        <path
          class="c-mask-layer__dashes"
          :class="`c-mask-layer__dashes_${kind}`"
          :d="ants[kind].path.value"
          :data-testid="`${testid}-ants-${kind}`"
        />
      </template>
    </svg>
    <div
      v-if="centre && !hand"
      class="c-mask-layer__ring"
      :style="{
        '--ring-x': px(centre.x),
        '--ring-y': px(centre.y),
        '--ring-d': px(tip),
        '--ring-arm': String(SIGN_ARM),
      }"
      :data-testid="`${testid}-ring`"
    >
      <span
        class="c-mask-layer__sign"
        :class="{ 'c-mask-layer__sign_minus': erases }"
        :data-testid="`${testid}-sign`"
      />
    </div>
    <div
      v-if="sizing"
      class="c-mask-layer__size"
      :style="{ '--ring-x': px(sizing.at.x), '--ring-y': px(sizing.at.y) }"
      :data-testid="`${testid}-size`"
    >
      {{ sizeLabel }}
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the look of the painted area is `+mask-stripes`; the root only states its custom properties for the canvas to read. `--unit` (the
// `scale` prop's inverse, set on the root) is the one source of the zoom here: `--screen-px` is one screen px in frame px
.c-mask-layer
  --screen-px: calc(#{size(hairline)} * var(--unit))
  +mask-stripes(false)

// the ring replaces the native cursor of a mouse or a pen while the layer is shown: the root has no box of its own (its children
// are absolute), so the canvas takes the hit test there and inherits the cursor; its events bubble to the stage as before
.c-mask-layer_bare
  cursor: none

.c-mask-layer_bare .c-mask-layer__paint
  pointer-events: auto

// the canvas has the frame's pixels and fills the stage's overlay box, which is the same size
.c-mask-layer__paint
  position: absolute
  top: 0
  left: 0
  width: 100%
  height: 100%
  pointer-events: none

// the outline lies over the stripes in the box's own px; its line and dashes keep their width on the screen at any zoom (`--screen-px`
// is a screen px in frame px) and step a quarter of the dash period every 100 ms; they hide from a stroke's press until the trace after it lands, reduced motion stills them.
// `--ants-dash` is the dash length and so the owner of the period: the keyframe `c-mask-ants` moves the dashes by two of them
.c-mask-layer__ants
  position: absolute
  top: 0
  left: 0
  width: 100%
  height: 100%
  overflow: visible
  pointer-events: none
  fill: none
  stroke-width: var(--screen-px)

.c-mask-layer__under
  stroke: scrim()

.c-mask-layer__dashes
  --ants-dash: calc(4 * var(--screen-px))
  stroke-dasharray: var(--ants-dash) var(--ants-dash)
  animation: c-mask-ants calc(4 * #{dur(fast)}) steps(4) infinite
  +reduced-motion
    animation: none

// each kind's outline wears the tone of its stripes: remove red, fix teal, detail violet
.c-mask-layer__dashes_remove
  stroke: var(--mask-remove-light)

.c-mask-layer__dashes_edit
  stroke: var(--mask-edit-light)

.c-mask-layer__dashes_detail
  stroke: var(--mask-detail-light)

.c-mask-layer__ants_hidden
  visibility: hidden

// the tip's outline, centred on the pointer: a white line with a dark one just inside it, so it shows on any picture; the lines
// keep their width on the screen at any zoom; `corner-shape: round` keeps them circles under the global squircle
.c-mask-layer__ring
  --ring-line: var(--screen-px)
  position: absolute
  top: var(--ring-y)
  left: var(--ring-x)
  width: var(--ring-d)
  height: var(--ring-d)
  transform: translate(-50%, -50%)
  border: var(--ring-line) solid accent()
  border-radius: radius(round)
  corner-shape: round
  pointer-events: none

.c-mask-layer__ring::after
  content: ''
  position: absolute
  inset: 0
  border: var(--ring-line) solid scrim()
  border-radius: radius(round)
  corner-shape: round

// the mode in force: a «+» (it paints) or a «−» (it erases) through the centre (the centre's only mark), lines one screen px thick in the outline's tone,
// translucent, `--ring-arm` screen px long at any tip
.c-mask-layer__sign
  position: absolute
  top: 50%
  left: 50%
  --arm: calc(var(--ring-arm) * var(--screen-px))
  width: var(--arm)
  height: var(--arm)
  transform: translate(-50%, -50%)
  background-image: linear-gradient(accent(), accent()), linear-gradient(accent(), accent())
  background-position: center
  background-repeat: no-repeat
  background-size: 100% var(--ring-line), var(--ring-line) 100%
  opacity: .75

.c-mask-layer__sign_minus
  background-image: linear-gradient(accent(), accent())
  background-size: 100% var(--ring-line)

// the size while a Ctrl drag sets it: a pill on the scrim at the ring's centre, kept a screen size by the reverse of the box's scale
.c-mask-layer__size
  position: absolute
  top: var(--ring-y)
  left: var(--ring-x)
  transform: translate(-50%, -50%) scale(var(--unit))
  padding: 0 space(2)
  border-radius: radius(round)
  background: scrim()
  white-space: nowrap
  pointer-events: none
  +text(small-value)
</style>
