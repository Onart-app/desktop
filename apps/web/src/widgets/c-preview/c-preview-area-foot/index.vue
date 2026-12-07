<script setup lang="ts">
import CPreviewAreaCount from '../c-preview-area-count/index.vue';
import CPreviewAreaKinds from '../c-preview-area-kinds/index.vue';
import CPreviewAreaLeave from '../c-preview-area-leave/index.vue';
import CPreviewAreaSize from '../c-preview-area-size/index.vue';

import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-area-foot :area />` — the phone's bottom row of the area mode: the kind toggle, the tip's size across the width and, after it as a group of its own,
 * ✓ «Застосувати» and ✗ «Скасувати» (the floating bar has no room for them beside the tools). Every item is a finger's target.
 */
defineProps<{ area: AreaMode }>();
</script>

<template>
  <div class="c-preview-area-foot" data-testid="area-foot">
    <c-preview-area-kinds v-if="area.canPaint.value" :area="area" />
    <c-preview-area-size v-if="area.sizing.value" class="c-preview-area-foot__size" :area="area" />
    <c-preview-area-count v-else class="c-preview-area-foot__size" :area="area" />
    <c-preview-area-leave class="c-preview-area-foot__leave" :area="area" />
  </div>
</template>

<style lang="sass" scoped>
// a finger's rows: the slider has a line of its own above (its label and value need the width the three kinds and the group leave it
// short of on a phone), then the kinds and, after them as a group, the leave buttons a group's gap (12 px with the row's 4) away
.c-preview-area-foot
  --row-h: #{size(touch-target)}
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(3)
  min-width: 0

.c-preview-area-foot__size
  order: -1
  flex: 1 0 100%
  min-width: 0
</style>
