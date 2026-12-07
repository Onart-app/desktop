<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';

import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-area-count :area />` — how many layout boxes the visit holds, in the place of the tip's size while the boxes tool is chosen: the
 * tool's word at the left and the number at the right, in the row the size's slider stands in (the same width and height). It takes no clicks.
 */
const props = defineProps<{ area: AreaMode }>();
const { boxes } = props.area;
</script>

<template>
  <div class="c-preview-area-count" data-testid="area-count">
    <span class="c-preview-area-count__name">{{ w().web.widgets.cPreview.area.boxes }}</span>
    <b class="c-preview-area-count__value">{{ boxes.count.value }}</b>
  </div>
</template>

<style lang="sass" scoped>
// the word and the number stand on the slider's own insets: a track of that width at each end holds the room, so the slot sets no padding
.c-preview-area-count
  display: grid
  grid-template-columns: space(3) 1fr auto space(3)
  align-items: center
  height: var(--row-h)
  width: size(slider-compact-w)
  min-width: size(slider-compact-min-w)
  user-select: none

.c-preview-area-count__name
  grid-column: 2
  +text(label, 2)

.c-preview-area-count__value
  grid-column: 3
  +text(label, 1)
  font-variant-numeric: tabular-nums
</style>
