<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { clamp, focusLeft } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-stepper v-model="count" label="Кількість" :min="1" :max="8" />` — a stepper counts things (frames, variants) and steps the window's zoom over its own stops: a whole number as a parameter
 * cell: the label, and under it − · number · + side by side, centred in the
 * rest of the cell . The number is a field: a number in range takes effect as it is typed, anything
 * else goes back to the value on blur or Enter; ↑ / ↓ step by one, and the wheel does while the cell holds the focus (never on hover, so the wheel over a panel scrolls the panel). − and + are disabled
 * at the ends, where the other one makes them possible again. A click anywhere in the cell but on − and +
 * types the number, its digits selected, as a slider's click does; a click in the field being typed
 * places the caret. With a `prefix` the sign and the digits are one token with `space(3)` of room to − and +.
 * `bare` drops the visible label, which stays the group's and the field's accessible name.
 * `stops` are the only values it takes, smallest first (the window's zoom, whose steps the shell fixes): − and + go to the neighbouring
 * stop, a typed number takes effect when it is a stop and lands on the nearest one on blur or Enter, and `min` and `max` are the first
 * and the last stop. `suffix` is the unit after the number («%»). A value on a free scale (a depth, a size) is a
 * `c-slider`, never a stepper. `--stepper-h` (set by the owner) is the height of − and + and the field, 32 px by default.
 */
const props = withDefaults(
  defineProps<{
    modelValue: number;
    /** The cell's label and the field's accessible name. */
    label: string;
    /** The ends of a typed number. */
    min?: number | undefined;
    max?: number | undefined;
    /** The tooltips of − and +. */
    lessLabel?: string | undefined;
    moreLabel?: string | undefined;
    /** A sign before the number that says what it is, such as «×» for a count. */
    prefix?: string;
    /** A unit after the number, such as «%»; the digits and the unit are one token. */
    suffix?: string;
    /** The values it may take, smallest first: they replace `min` and `max`, and − and + move between them. */
    stops?: readonly number[] | undefined;
    /** The label is only the accessible name: the content says what the cell is . */
    bare?: boolean;
    /** The label stands at the cell's left and − · number · + at its right, both centred on one line (a settings cell), instead of the label over the group. */
    row?: boolean;
    /** A typed number takes effect on Enter or blur, never as it is typed: for a count whose change sends a call («12» is one call, not «1» then «12»). */
    settled?: boolean;
    /** − and + stay out of the Tab order (a stepper in a row of a list whose keys walk its rows); a click still focuses the field. */
    offTab?: boolean;
    /** The value cannot change now but may later in the same view: − and + disabled, the field read-only, `aria-disabled`, still focusable; typing, the keys and the wheel change nothing. */
    disabled?: boolean;
    /** Why it is `disabled`: the tooltip's text, for the pointer and for the keyboard focus alike. */
    hint?: string | undefined;
  }>(),
  {
    prefix: '',
    suffix: '',
    stops: undefined,
    bare: false,
    row: false,
    settled: false,
    offTab: false,
    disabled: false,
    hint: undefined,
  },
);

const lessShown = computed(() => props.lessLabel ?? w().web.shared.ui.stepper.less);
const moreShown = computed(() => props.moreLabel ?? w().web.shared.ui.stepper.more);

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

/** The lowest and the highest value. */
const low = computed(() => props.stops?.[0] ?? props.min ?? 0);
const high = computed(() => props.stops?.at(-1) ?? props.max ?? low.value);

const text = ref(String(props.modelValue));
const field = ref<HTMLInputElement | null>(null);
const root = ref<HTMLElement | null>(null);
/** Whether the field was being typed when the press began: then the click places the caret and selects nothing. */
let typing = false;

watch(
  () => props.modelValue,
  (value) => {
    text.value = String(value);
  },
);

/** `value` as the stepper holds it: the nearest stop (the lower of two), or a whole number in range. */
function landed(value: number): number {
  const stops = props.stops;
  if (stops === undefined || stops.length === 0) {
    return clamp(Math.round(value), low.value, high.value);
  }
  return stops.reduce((best, stop) =>
    Math.abs(stop - value) < Math.abs(best - value) ? stop : best,
  );
}

/** Puts `value` in range and sends it; the field shows the result. */
function set(value: number): void {
  if (props.disabled) {
    return;
  }
  const next = landed(value);
  text.value = String(next);
  if (next !== props.modelValue) {
    emit('update:modelValue', next);
  }
}

/** One step: the neighbouring stop beyond the value, or the value ± 1 without stops. */
function step(direction: 1 | -1): void {
  const stops = props.stops;
  if (stops === undefined || stops.length === 0) {
    set(props.modelValue + direction);
    return;
  }
  const beyond = stops.filter((stop) =>
    direction === 1 ? stop > props.modelValue : stop < props.modelValue,
  );
  set((direction === 1 ? beyond[0] : beyond.at(-1)) ?? props.modelValue);
}

/** The wheel steps only while the cell holds the focus; over an unfocused one it is left alone, so the page under it scrolls. */
function onWheel(event: WheelEvent): void {
  if (!(
    event.currentTarget instanceof Element && event.currentTarget.contains(document.activeElement)
  )) {
    return;
  }
  event.preventDefault();
  step(event.deltaY < 0 ? 1 : -1);
}

/** A whole number in range (a stop, with stops) takes effect at once; anything else waits for blur or Enter. */
function onInput(): void {
  if (props.settled || props.disabled) {
    return;
  }
  const typed = text.value.trim();
  const value = Number(typed);
  const allowed = props.stops === undefined || props.stops.includes(value);
  if (
    typed !== '' &&
    Number.isInteger(value) &&
    value >= low.value &&
    value <= high.value &&
    allowed
  ) {
    emit('update:modelValue', value);
  }
}

function onPress(): void {
  typing = field.value !== null && document.activeElement === field.value;
}

/** A click in the cell, − and + aside, starts typing: the field takes the focus with its digits selected. */
function onClick(event: MouseEvent): void {
  if (typing || (event.target instanceof Element && event.target.closest('button') !== null)) {
    return;
  }
  field.value?.focus();
  field.value?.select();
}

/** A blur commits only when the focus really left; the window losing it (Alt+Tab, a native dialog) keeps the draft and sends nothing. */
function onBlur(event: FocusEvent): void {
  if (focusLeft(event)) {
    commit();
  }
}

/** Blur or Enter: a number goes in range, anything else back to the value. */
function commit(): void {
  const value = Number(text.value.trim());
  if (text.value.trim() === '' || !Number.isFinite(value)) {
    text.value = String(props.modelValue);
    return;
  }
  set(value);
}
</script>

<template>
  <div
    ref="root"
    class="c-stepper"
    :class="{ 'c-stepper_disabled': disabled, 'c-stepper_row': row }"
    role="group"
    :aria-label="label"
    :aria-disabled="disabled || undefined"
    @wheel="onWheel"
    @pointerdown="onPress"
    @click="onClick"
  >
    <span v-if="!bare" class="c-stepper__label">{{ label }}</span>
    <div class="c-stepper__line">
      <c-icon-button
        icon="subtract"
        :label="lessShown"
        :disabled="disabled || modelValue <= low"
        :tabindex="offTab ? -1 : undefined"
        @click="step(-1)"
      />
      <span v-if="prefix" class="c-stepper__prefix" aria-hidden="true">{{ prefix }}</span>
      <input
        ref="field"
        v-model="text"
        class="c-stepper__input"
        :class="{
          'c-stepper__input_fit': prefix !== '',
          'c-stepper__input_unit': suffix !== '' && prefix === '',
        }"
        inputmode="numeric"
        :readonly="disabled"
        :aria-label="label"
        :tabindex="offTab ? -1 : undefined"
        @input="onInput"
        @blur="onBlur"
        @keydown.enter.prevent="commit"
        @keydown.up.prevent="step(1)"
        @keydown.down.prevent="step(-1)"
      />
      <span v-if="suffix" class="c-stepper__suffix" aria-hidden="true">{{ suffix }}</span>
      <c-icon-button
        icon="add"
        :label="moreShown"
        :disabled="disabled || modelValue >= high"
        :tabindex="offTab ? -1 : undefined"
        @click="step(1)"
      />
    </div>
    <c-tooltip :target="root" :text="disabled ? (hint ?? '') : ''" />
  </div>
</template>

<style lang="sass" scoped>
// a cell: the label, then − · number · + side by side, the group centred in the rest of the cell
.c-stepper
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0
  min-height: size(cell-min-h)
  padding: space(3) space(4)
  // the whole cell types the number (− and + keep their own pointer)
  cursor: text

.c-stepper__label
  white-space: nowrap
  +text(label)

// the row's height is the cell's own, unless the owner names another (`--stepper-h`: a sheet's 48 px touch size)
.c-stepper__line
  --row-h: var(--stepper-h, #{size(control-sm)})
  display: flex
  flex: 1
  align-items: center
  justify-content: center
  min-width: 0

// the sign and the number are one token («×2»): the same type and tone, no gap, the group centred
.c-stepper__prefix
  margin-left: space(3)
  +text(value)

// the number takes its real width (its digits), never a box of the widest one
.c-stepper__input
  field-sizing: content
  min-width: space(2)
  // as tall as the − and + beside it (the row's height)
  height: row-h(control-sm)
  padding: 0
  text-align: center
  font-variant-numeric: tabular-nums
  outline: none
  background: none
  +text(value)

// with a sign the number stands at the sign's side, so the sign touches the first digit
.c-stepper__input_fit
  margin-right: space(3)
  text-align: left

// the unit after the number: the digits stand at its side, so the unit touches the last digit, and − and + keep the same room as with a sign
.c-stepper__input_unit
  margin-left: space(3)
  text-align: right

.c-stepper__suffix
  margin-right: space(3)
  +text(value)

// the label at the left, the group at the right, both centred on the cell's one line
.c-stepper_row
  flex-direction: row
  align-items: center
  justify-content: space-between
  gap: space(3)

.c-stepper_row .c-stepper__line
  flex: none

// a count that cannot change now: the number takes the tertiary tone, and the cell no longer invites typing
.c-stepper_disabled
  cursor: default

.c-stepper_disabled .c-stepper__prefix,
.c-stepper_disabled .c-stepper__input,
.c-stepper_disabled .c-stepper__suffix
  +tone(3)
</style>
