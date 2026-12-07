<script setup lang="ts">
import { arrowOf, isEnd, isHome, stepsCoarsely } from '../../../lib/index.ts';
import CSlider from '../../c-slider/index.vue';

import type { MenuItem, MenuSliderSpec } from '../menu-model.ts';

/**
 * `<c-menu-slider :item :spec @slide />` — a slider row of `c-menu`: a control that no longer fits its
 * row keeps its own form in the «⋯» menu. The row is the toolbar's own `c-slider compact` (its two grid icons, drag to change; the
 * label is its accessible name only), as wide as the menu; the row itself takes the menu's keys (↑ ↓ move on) and ← → step the value, so
 * the keyboard never gets stuck in it (Home / End set the least and the most; the menu leaves a key the row has taken). A press on it
 * never closes the menu.
 */
const props = defineProps<{
  item: MenuItem;
  spec: MenuSliderSpec;
}>();
const emit = defineEmits<{
  /** The value changed. */
  slide: [value: number];
}>();

/** The value a key sets on the row: ← → one step (by `by`), Home and End the ends; undefined for any other key. */
function valueOf(event: KeyboardEvent, spec: MenuSliderSpec, by: number): number | undefined {
  const arrow = arrowOf(event);
  if (arrow === 'right') {
    return spec.current + by;
  }
  if (arrow === 'left') {
    return spec.current - by;
  }
  if (isHome(event)) {
    return spec.min;
  }
  return isEnd(event) ? spec.max : undefined;
}

/** ← → (Shift: ×10) and Home / End on the focused row; the slider inside is a pointer control here. */
function onKeydown(event: KeyboardEvent): void {
  const { spec } = props;
  const by = (stepsCoarsely(event) ? 10 : 1) * spec.step;
  const value = valueOf(event, spec, by);
  if (value !== undefined && event.target === event.currentTarget) {
    event.preventDefault();
    emit('slide', Math.min(spec.max, Math.max(spec.min, value)));
  }
}
</script>

<template>
  <div
    class="c-menu-slider"
    data-menu-row
    tabindex="-1"
    role="group"
    :aria-label="item.label"
    :data-menu-value="item.value"
    @keydown="onKeydown"
  >
    <c-slider
      class="c-menu-slider__slider"
      :model-value="spec.current"
      :label="item.label"
      :min="spec.min"
      :max="spec.max"
      :step="spec.step"
      :default-value="spec.defaultValue"
      compact
      tabindex="-1"
      @update:model-value="(value) => emit('slide', value)"
    />
  </div>
</template>

<style lang="sass" scoped>
// the slider fills the menu's width, at the toolbar's own height; the row's focus shows as the slider's own lighter fill
.c-menu-slider
  flex: none
  display: flex
  align-items: center

.c-menu-slider__slider
  flex: 1 1 0
  min-width: 0

.c-menu-slider:focus
  outline: none

.c-menu-slider:focus-visible :deep(.c-slider__fill)
  background: var(--runner-hover)
</style>
