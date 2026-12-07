<script setup lang="ts">
import CSlider from '../c-slider/index.vue';

/**
 * `<c-recommended-slider v-model="steps" :spec="{ label: 'Кроки', min: 1, max: 60, step: 1 }" :recommended="30" />` — a `c-slider` of a
 * model's parameters panel (the «Моделі зображень» and «Асистент» settings): the model's recommended value is where reset goes back to and where the
 * track's notch stands. `spec` is the row the panel's view decided (any object with these four keys, and a `limit` where a typed value may go above the track).
 * `stops` makes it rest only on those values (the assistant's context: 4 · 8 · 16 …), `unit` follows the value («8k»). Attributes (the test id) land on the slider.
 */
defineProps<{
  spec: { label: string; min: number; max: number; step: number; limit?: number | undefined };
  /** The model's own value: the reset and the notch. */
  recommended: number;
  /** The only values it may rest on, ascending. */
  stops?: readonly number[] | undefined;
  /** Appended to the value. */
  unit?: string | undefined;
}>();
const model = defineModel<number>({ required: true });
</script>

<template>
  <c-slider
    v-model="model"
    :label="spec.label"
    :min="spec.min"
    :max="spec.max"
    :step="spec.step"
    :limit="spec.limit"
    :stops="stops"
    :unit="unit ?? ''"
    :default-value="recommended"
    :notch="recommended"
  />
</template>
