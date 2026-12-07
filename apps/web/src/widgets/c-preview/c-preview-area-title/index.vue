<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';

import { CIcon } from '../../../shared/ui/index.ts';

import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-area-title :area />` — the name of the open mode at the stage's top centre: «Ділянки» and, after it, the small icon of each kind
 * of area painted so far, each in the tone of its stripes (remove red, fix teal, detail violet). A pill on the picture's shade, the shape the footer's counter
 * takes over a zoomed picture. It takes no clicks.
 */
const props = defineProps<{ area: AreaMode }>();
const { painted } = props.area;
</script>

<template>
  <div class="c-preview-area-title" data-testid="area-title">
    <span class="c-preview-area-title__name">{{ w().web.widgets.cPreview.area.title }}</span>
    <c-icon
      v-if="painted.remove"
      class="c-preview-area-title__kind c-preview-area-title__kind_remove"
      name="trash"
      data-testid="area-title-remove"
    />
    <c-icon
      v-if="painted.edit"
      class="c-preview-area-title__kind c-preview-area-title__kind_edit"
      name="edit-area"
      data-testid="area-title-edit"
    />
    <c-icon
      v-if="painted.detail"
      class="c-preview-area-title__kind c-preview-area-title__kind_detail"
      name="detail"
      data-testid="area-title-detail"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-area-title
  +mode-pill
  +mask-stripes(false)
  user-select: none
  pointer-events: none

.c-preview-area-title__name
  +text(label, 1)
  white-space: nowrap

// each kind's icon wears the tone of its stripes
.c-preview-area-title__kind_remove
  color: var(--mask-remove-light)

.c-preview-area-title__kind_edit
  color: var(--mask-edit-light)

.c-preview-area-title__kind_detail
  color: var(--mask-detail-light)
</style>
