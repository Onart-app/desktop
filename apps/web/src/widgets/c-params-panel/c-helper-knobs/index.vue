<script setup lang="ts">
import { SLIDER_ROWS } from '../../../entities/llm/index.ts';
import { CRecommendedSlider } from '../../../shared/ui/index.ts';

import type { HelperSampling } from '../../../features/compose/index.ts';

/**
 * «Асистент» of «Детальніше»: the prompt helper's five sampling values as sliders on the «Асистент» card's
 * rows (`SLIDER_ROWS`: «Температура | Top-p», «Top-k | Min-p», «Повтори»), laid out as the panel's other cells (a hairline over
 * each row and between the two cells). The notch and the reset (double-click, Backspace) are the active helper model's own
 * values from «Асистент»; a value that departs reads primary and rides the next ✦ or «Промт із зображення» call alone, so the
 * card's stored values never change here. `sampling` is `useHelperSampling()`, which `c-more-section` owns. Test ids:
 * `helper-slider-<key>`.
 */
defineProps<{ sampling: HelperSampling }>();
</script>

<template>
  <div v-if="sampling.base.value" class="c-helper-knobs">
    <div
      v-for="row in SLIDER_ROWS"
      :key="row[0]?.key"
      class="c-helper-knobs__row"
      :class="{ 'c-helper-knobs__row_single': row.length === 1 }"
    >
      <div
        v-for="(one, index) in row"
        :key="one.key"
        class="c-helper-knobs__cell"
        :class="{ 'c-helper-knobs__cell_next': index > 0 }"
      >
        <c-recommended-slider
          :model-value="sampling.valueOf(one.key)"
          :spec="one"
          :recommended="sampling.base.value[one.key]"
          :data-testid="`helper-slider-${one.key}`"
          @update:model-value="(value) => sampling.set(one.key, value)"
        />
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-helper-knobs
  min-width: 0

.c-helper-knobs__row
  display: grid
  +cell-tracks
  +hairline(top)

.c-helper-knobs__row_single
  grid-template-columns: minmax(0, 1fr)

// the cells of the panel's slider rows (c-tuning-cells): 16 px of padding, the last cell ends at the scroll gutter
.c-helper-knobs__cell
  padding: space(3) space(4)

.c-helper-knobs__row_single .c-helper-knobs__cell,
.c-helper-knobs__cell_next
  padding-right: var(--scroll-pad-end, #{space(4)})

.c-helper-knobs__cell_next
  +hairline(left)
</style>
