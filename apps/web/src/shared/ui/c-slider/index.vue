<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  arrowOf,
  isEnd,
  isEnter,
  focusLeft,
  isHome,
  shortcutPressed,
  stepsCoarsely,
  trackPress,
} from '../../lib/index.ts';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import {
  compactPart,
  dragValue,
  fillPercent,
  formatSliderValue,
  notchCrossesLabel,
  notchX,
  parseSliderInput,
  snapValue,
  stepValue,
  valueAt,
} from './slider-math.ts';

import type { Press, PressEnd } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';

/** A click types the value after this wait, unless it is the first half of a double-click. */
const CLICK_TO_EDIT_MS = 230;

/**
 * `<c-slider v-model="steps" label="Кроки" :min="1" :max="60" :default-value="30" />` — the
 * two-in-one slider: one rounded area (32 px) in the track of its surface (a fine step below it), filled from the left by the runner (a fine step above it; grey, never white) and
 * drawn inside the track with a well's padding, so the track rings the fill as a segmented well rings its lit item, with the
 * label inside on the left and the value inside on the right, no line and no thumb. Drag anywhere
 * to change (relative, Shift = coarse; Esc or a right click during the drag puts the value back; the press is `trackPress`), click to type the value, ← → ↑ ↓ step (Shift ×10), Home /
 * End jump, double-click or Backspace / Delete reset to `defaultValue`; the wheel steps it only while it holds the focus (Shift ×10),
 * never on hover, so the wheel over a panel scrolls the panel. `notch` marks a value on the track
 * with a dim line across
 * its full height (the profile's own number of steps); where that line would cross the label or the value it is drawn as two short ticks at the track's edges, clear of the text. `compact` drops the label and the value and
 * shows two small icons at its ends (the tile-size slider); a click on its track moves the value to the point clicked (it types nothing), and with
 * `stepIcons` a click on an end icon asks for a step instead (`nudge`, -1 at the start, 1 at the end): what a step is, is the parent's to say.
 * `limit` lets a typed value go above `max` up to it, and `floor` below `min` down to it (the track
 * then reads full or empty); with either, a typed value outside `floor`..`limit` is refused and the value stays, where without them a typed value is clamped.
 * `stops` lists the only values it may rest on (a zoom's set steps): a drag, a key, the wheel and a typed value land on the nearest; `min` and `max` are the
 * first and the last; `stopWords` names a stop in words (the last step «Ніколи»), and `loose` lets a typed value rest between the stops. A press or a drag with the mouse leaves no focus ring (`data-ring-off`, off at the next key or blur): only Tab shows it. Its height is its row's (`+row`), 36 in none.
 * `disabled` is a value that cannot be changed now but may be later in the same view: `aria-disabled`, the tertiary tone, still focusable
 * (its `reason` is the tooltip, so the keyboard hears it too); a press, a key, the wheel, a double-click and the typed field change nothing.
 */
const props = withDefaults(
  defineProps<{
    label?: string;
    min?: number;
    max?: number;
    step?: number;
    /** The only values it may rest on, ascending (a zoom's 90%, 100%, 110%): a drag, a key, the wheel and a typed value land on the nearest; `min` and `max` are the first and the last, `step` is not used. */
    stops?: readonly number[] | undefined;
    /** The word a stop reads as instead of its number (a last step «Ніколи»), by the stop's value; a field opened on it starts empty. */
    stopWords?: Readonly<Record<number, string>> | undefined;
    /** With `stops`, a typed value rests where it was typed (clamped to `min`..`limit`, else `max`), between the stops, instead of landing on the nearest stop. */
    loose?: boolean;
    /** Appended to the value: `%`, ` px`. */
    unit?: string;
    /** The most a typed value may reach, above `max`; without it a typed value is clamped to `max`. */
    limit?: number | undefined;
    /** The least a typed value may reach, below `min`; without it a typed value is clamped to `min`. */
    floor?: number | undefined;
    /** What reset restores; without it reset does nothing and no value reads as «changed». */
    defaultValue?: number | undefined;
    /** A value to mark on the track. */
    notch?: number | undefined;
    compact?: boolean;
    /** The two end icons of a compact slider are steps: a press on one emits `nudge`. */
    stepIcons?: boolean;
    /** The icons at the two ends of a compact slider. */
    iconStart?: IconName;
    iconEnd?: IconName;
    /** The value cannot be changed now: it is dimmed, stays focusable, and takes no press, key or wheel. */
    disabled?: boolean;
    /** Why it is `disabled`: the tooltip's text, for the pointer and for the keyboard focus alike. */
    reason?: string | undefined;
  }>(),
  {
    disabled: false,
    reason: undefined,
    label: '',
    min: 0,
    max: 100,
    step: 1,
    stops: undefined,
    stopWords: undefined,
    loose: false,
    unit: '',
    limit: undefined,
    floor: undefined,
    defaultValue: undefined,
    notch: undefined,
    compact: false,
    stepIcons: false,
    iconStart: 'grid-small',
    iconEnd: 'grid-large',
  },
);

const model = defineModel<number>({ required: true });
/** The ends the accessible range states: the track's, widened to a typed value beyond it. */
const announced = computed(() => ({
  min: Math.min(props.min, model.value),
  max: Math.max(props.max, model.value),
}));

const emit = defineEmits<{
  /** An end icon of a compact slider with `stepIcons` was pressed: -1 at the start, 1 at the end. */
  nudge: [direction: 1 | -1];
  /** The value went back to `defaultValue` (a double-click, Backspace, Delete): after the model was set. */
  reset: [];
}>();

const root = ref<HTMLElement | null>(null);
const startIcon = ref<InstanceType<typeof CIcon> | null>(null);
const endIcon = ref<InstanceType<typeof CIcon> | null>(null);
const markEl = ref<HTMLElement | null>(null);
const labelEl = ref<HTMLElement | null>(null);
const valueEl = ref<HTMLElement | null>(null);
/** The notch would cross the label or the value: it is drawn as ticks at the edges instead of a full-height line. */
const notchCut = ref(false);
const input = ref<HTMLInputElement | null>(null);
const editing = ref(false);
const dragging = ref(false);
/** The focus came from the mouse (a press or a drag): no ring until a key is pressed or the slider is left. */
const byPointer = ref(false);
const draft = ref('');
let press: Press | undefined;
let startX = 0;
let startValue = 0;
let editTimer = 0;

const range = computed(() => ({
  min: props.min,
  max: props.max,
  step: props.step,
  stops: props.stops,
}));
const percent = computed(() => fillPercent(model.value, range.value));
const text = computed(
  () => props.stopWords?.[model.value] ?? formatSliderValue(model.value, props.unit),
);
const notchPercent = computed(() =>
  props.notch === undefined ? null : fillPercent(props.notch, range.value),
);

/** Measures the notch against the label and the value (the layout decides: a label is as wide as its words, a value as its digits). The notch stands on the fill's own width, as `notchX` has it. */
function measureNotch(): void {
  const box = markEl.value?.getBoundingClientRect();
  const words = labelEl.value?.getBoundingClientRect();
  if (box === undefined || words === undefined || notchPercent.value === null) {
    notchCut.value = false;
    return;
  }
  const at = notchX(notchPercent.value, box.left, box.width);
  const figure = valueEl.value?.getBoundingClientRect();
  notchCut.value =
    notchCrossesLabel(at, words.left, words.right) ||
    (figure !== undefined && notchCrossesLabel(at, figure.left, figure.right));
}
let sizes: ResizeObserver | undefined;
onMounted(() => {
  measureNotch();
  if (typeof ResizeObserver !== 'undefined' && root.value !== null) {
    sizes = new ResizeObserver(measureNotch);
    sizes.observe(root.value);
  }
});
watch(
  () => [props.notch, props.min, props.max, props.label, text.value],
  () => {
    void nextTick(measureNotch);
  },
);
const changed = computed(
  () => props.defaultValue !== undefined && model.value !== props.defaultValue,
);

/** The range a value may be kept in beyond the track: from `floor` to `limit` when there are any. */
const reach = computed(() => ({
  ...range.value,
  min: Math.min(props.floor ?? props.min, props.min),
  max: Math.max(props.limit ?? props.max, props.max),
}));
/** Whether a typed value may go past the track's ends. */
const beyond = computed(() => props.limit !== undefined || props.floor !== undefined);

/** A step from the current value; where it stands past an end (a typed value, with a `limit` or `floor`) it steps on from there instead of being pulled back to the track. */
function set(value: number, coarse = false): void {
  const outside = beyond.value && (model.value > props.max || model.value < props.min);
  model.value = snapValue(value, outside ? reach.value : range.value, coarse);
}

function reset(): void {
  clearTimeout(editTimer);
  if (!props.disabled && props.defaultValue !== undefined) {
    model.value = snapValue(props.defaultValue, beyond.value ? reach.value : range.value);
    emit('reset');
  }
}

/** A typed value: clamped into the range, or, with a `limit` or `floor`, taken as typed and refused outside `floor`..`limit`. */
function setTyped(value: number): void {
  if (props.loose && props.stops !== undefined) {
    model.value = Math.min(Math.max(value, props.min), props.limit ?? props.max);
    return;
  }
  if (!beyond.value) {
    set(value);
    return;
  }
  if (value >= (props.floor ?? props.min) && value <= (props.limit ?? props.max)) {
    model.value = snapValue(value, reach.value);
  }
}

async function edit(): Promise<void> {
  if (props.compact) {
    return;
  }
  draft.value = props.stopWords?.[model.value] === undefined ? formatSliderValue(model.value) : '';
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.select();
}

/**
 * Ends the typed edit. Enter and Esc `refocus` the slider; a blur does not (the focus is going where the user clicked, and taking it back
 * costs him a second click), and a blur from the window losing focus (Alt+Tab) leaves the edit open.
 */
function finishEdit(commit: boolean, refocus: boolean): void {
  if (!editing.value || (!refocus && !focusLeft())) {
    return;
  }
  editing.value = false;
  const typed = parseSliderInput(draft.value);
  if (commit && typed !== null) {
    setTyped(typed);
  }
  if (refocus) {
    // the key that ended the edit is a keyboard's: the ring shows on the slider it returns to, even after a mouse press opened the editor
    byPointer.value = false;
    root.value?.focus({ preventScroll: true });
  }
}

/** The pointer moved past the slop with the press held: the value follows it, relative to where the press began. */
function onDrag(event: PointerEvent): void {
  if (root.value === null) {
    return;
  }
  dragging.value = true;
  model.value = dragValue(
    {
      start: startValue,
      deltaX: event.clientX - startX,
      trackWidth: root.value.clientWidth,
      coarse: stepsCoarsely(event),
    },
    range.value,
  );
}

/** A compact slider's icon on the x axis, or `edge` twice when it is not drawn. */
function iconBox(
  icon: InstanceType<typeof CIcon> | null,
  edge: number,
): { left: number; right: number } {
  const el: unknown = icon?.$el;
  return el instanceof Element ? el.getBoundingClientRect() : { left: edge, right: edge };
}

/** A click on a compact slider: an end icon asks for a step (`stepIcons`), the track moves the value to the point clicked. */
function pressCompact(x: number): void {
  const el = root.value;
  const box = el?.getBoundingClientRect();
  if (el === null || box === undefined || box.width <= 0) {
    return;
  }
  const part = props.stepIcons
    ? compactPart(x, {
        left: box.left,
        right: box.right,
        startIconRight: iconBox(startIcon.value, box.left).right,
        endIconLeft: iconBox(endIcon.value, box.right).left,
        // an icon's room reaches as far past it as the slider's own padding
        reach: Number.parseFloat(getComputedStyle(el).paddingLeft) || 0,
      })
    : 'track';
  if (part === 'track') {
    model.value = valueAt((x - box.left) / box.width, range.value);
  } else {
    emit('nudge', part === 'start' ? -1 : 1);
  }
}

/**
 * Esc or a right click puts the value back; a plain click (no drag) acts on a compact slider (`pressCompact`) and else opens the
 * field after a wait.
 */
function onPressEnd({
  how,
  moved,
  event,
}: {
  how: PressEnd;
  moved: boolean;
  event?: PointerEvent;
}): void {
  press = undefined;
  dragging.value = false;
  if (how === 'esc' || how === 'right') {
    model.value = startValue;
  } else if (how === 'up' && !moved) {
    if (props.compact) {
      pressCompact(event?.clientX ?? startX);
      return;
    }
    clearTimeout(editTimer);
    editTimer = window.setTimeout(() => void edit(), CLICK_TO_EDIT_MS);
  }
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || editing.value || props.disabled) {
    return;
  }
  event.preventDefault();
  byPointer.value = true;
  press?.stop();
  startX = event.clientX;
  startValue = model.value;
  root.value?.focus({ preventScroll: true });
  press = trackPress(event, {
    axis: 'x',
    ...(root.value === null ? {} : { captureEl: root.value }),
    onMove: onDrag,
    onEnd: onPressEnd,
  });
}

function onKeydown(event: KeyboardEvent): void {
  byPointer.value = false;
  if (event.target !== root.value || props.disabled) {
    return;
  }
  const big = stepsCoarsely(event) ? 10 : 1;
  const arrow = arrowOf(event);
  if (arrow === 'right' || arrow === 'up') {
    set(stepValue(model.value, 1, range.value, big));
  } else if (arrow === 'left' || arrow === 'down') {
    set(stepValue(model.value, -1, range.value, big));
  } else if (isHome(event)) {
    set(props.min);
  } else if (isEnd(event)) {
    set(props.max);
  } else if (isEnter(event)) {
    void edit();
  } else if (shortcutPressed(event, 'slider') === 'generate.slider-reset') {
    reset();
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/** The wheel steps the value only while the slider holds the focus; over an unfocused one it is left alone, so the page under it scrolls. */
function onWheel(event: WheelEvent): void {
  if (
    props.disabled ||
    document.activeElement !== root.value ||
    editing.value ||
    event.deltaY === 0
  ) {
    return;
  }
  set(
    stepValue(model.value, event.deltaY < 0 ? 1 : -1, range.value, stepsCoarsely(event) ? 10 : 1),
  );
  event.preventDefault();
}

onBeforeUnmount(() => {
  clearTimeout(editTimer);
  press?.stop();
  sizes?.disconnect();
});
</script>

<template>
  <div
    ref="root"
    class="c-slider"
    :class="{
      'c-slider_compact': compact,
      'c-slider_dragging': dragging,
      'c-slider_changed': changed,
      'c-slider_disabled': disabled,
    }"
    role="slider"
    tabindex="0"
    :aria-disabled="disabled || undefined"
    :data-ring-off="byPointer ? '' : undefined"
    :aria-label="label"
    :aria-valuemin="announced.min"
    :aria-valuemax="announced.max"
    :aria-valuenow="model"
    :aria-valuetext="text"
    :style="{
      '--slider-fill': percent + '%',
      '--slider-notch': (notchPercent ?? 0) + '%',
    }"
    @pointerdown="onPointerDown"
    @dblclick="reset"
    @keydown="onKeydown"
    @blur="byPointer = false"
    @wheel="onWheel"
  >
    <span class="c-slider__well"><span class="c-slider__fill" /></span>
    <span v-if="notchPercent !== null && !compact" ref="markEl" class="c-slider__mark">
      <span class="c-slider__notch" :class="{ 'c-slider__notch_cut': notchCut }" />
    </span>
    <template v-if="compact">
      <c-icon ref="startIcon" class="c-slider__icon" :name="iconStart" />
      <c-icon ref="endIcon" class="c-slider__icon" :name="iconEnd" />
    </template>
    <template v-else>
      <span ref="labelEl" class="c-slider__label">{{ label }}</span>
      <input
        v-if="editing"
        ref="input"
        v-model="draft"
        class="c-slider__input"
        inputmode="decimal"
        :aria-label="w().web.shared.ui.sliderNumber(label)"
        @keydown.enter.prevent.stop="finishEdit(true, true)"
        @keydown.esc.prevent.stop="finishEdit(false, true)"
        @keydown.stop
        @pointerdown.stop
        @blur="finishEdit(true, false)"
      />
      <span v-else ref="valueEl" class="c-slider__value">{{ text }}</span>
    </template>
    <c-tooltip :target="root" :text="disabled ? (reason ?? '') : ''" />
  </div>
</template>

<style lang="sass" scoped>
// one rounded block: the value is a lighter fill from the left, the label and value sit inside
.c-slider
  position: relative
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(2)
  // the height of its row (`+row`), 36 in none
  height: row-h(slider)
  padding: 0 space(3)
  overflow: hidden
  +squircle(sm)
  +track
  cursor: ew-resize
  touch-action: none
  user-select: none

// its icons 8 px from every edge, as an item's content sits in a well; as tall as the row it stands in (the toolbar's wells beside it)
.c-slider_compact
  width: size(slider-compact-w)
  padding: 0 space(2)

// the box the fill's share is of: the track less a well's padding all round
.c-slider__well
  position: absolute
  inset: space(.5)
  pointer-events: none

// the box the notch's share is of: the fill's own width, the full height
.c-slider__mark
  position: absolute
  inset: 0 space(.5)
  pointer-events: none

.c-slider__fill
  position: absolute
  top: 0
  bottom: 0
  left: 0
  width: var(--slider-fill)
  border-radius: radius(xs)
  pointer-events: none
  +transition(background-color)
  +track(fill)

.c-slider:not([aria-disabled], [data-ring-off]):focus-visible .c-slider__fill,
.c-slider_dragging .c-slider__fill
  background: var(--runner-hover)

+can-hover()
  .c-slider:not([aria-disabled]):hover .c-slider__fill
    background: var(--runner-hover)

// the default's line: the slider's full height, dim — a mark, not a value; it stands where the fill's edge would be
.c-slider__notch
  position: absolute
  top: 0
  bottom: 0
  left: var(--slider-notch)
  width: size(hairline)
  background: text-ink(3)
  pointer-events: none

// where the line would cross the label or the value: only the track's two edges keep it, each as tall as the room above and below the label's line
$notch-tick: calc((#{row-h(slider)} - #{lh(2)}) / 2)

.c-slider__notch_cut
  mask-image: linear-gradient(to bottom, black $notch-tick, transparent $notch-tick, transparent calc(100% - #{$notch-tick}), black calc(100% - #{$notch-tick}))

.c-slider__label
  position: relative
  white-space: nowrap
  +text(label)

// the value is a value: one style with every other value of the panels; a quieter tone at the default, the full one once it differs
.c-slider__value
  position: relative
  white-space: nowrap
  font-variant-numeric: tabular-nums
  +text(value, 2)

.c-slider__input
  position: relative
  field-sizing: content
  min-width: space(2)
  padding: 0
  text-align: right
  font-variant-numeric: tabular-nums
  outline: none
  background: none
  +text(value, 2)

.c-slider_changed .c-slider__value,
.c-slider_changed .c-slider__input
  +tone(1)

.c-slider__icon
  position: relative
  pointer-events: none
  +tone(2, icon)

// a value that cannot change now: no drag cursor, no hover layer, the tertiary tone
.c-slider_disabled
  cursor: default

.c-slider_disabled .c-slider__label,
.c-slider_disabled .c-slider__value,
.c-slider_disabled .c-slider__icon
  +tone(3)
</style>
