<script setup lang="ts">
import { computed } from 'vue';

import { fractionPercent } from '../../lib/index.ts';

/**
 * `<c-progress :value="0.42" label="Хід завантаження" />` — the progress bar: a rounded bar 8 px high, a track a fine step below the
 * surface it lies on and a grey fill (the runner, a fine step above it) drawn inside the track a well's padding from its edges, at `value` (0..1, clamped). `value` null is a call that does not say how far
 * it is: a segment of a third travels along the track (none under reduced motion, where the bare track stays). It is a `progressbar`
 * with `aria-valuenow` in whole percent (none while it is indeterminate) and the label as its name; the fill width is the custom property
 * `--progress`. The parent places it (margins, inset: a bar is as wide as the text of its row, not the row) through a class on the same node;
 * attributes such as `data-testid` land on the root.
 */
const props = defineProps<{
  /** How far, from 0 to 1; null while it is not known how far. */
  value: number | null;
  /** What the bar measures: the accessible name. */
  label: string;
}>();

const percent = computed(() => (props.value === null ? null : fractionPercent(props.value)));
</script>

<template>
  <span
    class="c-progress"
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="percent ?? undefined"
    :style="{ '--progress': `${String(percent ?? 0)}%` }"
  >
    <span
      class="c-progress__fill"
      :class="{ 'c-progress__fill_travel': percent === null }"
      :data-indeterminate="percent === null ? '' : undefined"
    />
  </span>
</template>

<style lang="sass" scoped>
// 8 px high with the 4 px corner: the ends are half circles; the fill lies inside the track a well's padding from its edges, as a slider's does
.c-progress
  display: block
  overflow: hidden
  height: space(2)
  padding: space(.5)
  border-radius: radius(xs)
  +track

.c-progress__fill
  display: block
  width: var(--progress)
  height: 100%
  border-radius: radius(xs)
  +track(fill)

// a call that does not say how far it is: a segment (a third of the track) travels along it; under reduced motion only the track
// stays (a segment standing still would read as a progress of a third)
.c-progress__fill_travel
  width: size(bar-travel)
  +animate(c-queue-indeterminate, travel, infinite, inout)

  +reduced-motion
    display: none
</style>
