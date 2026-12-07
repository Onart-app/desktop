<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { BRUSH_MAX, BRUSH_MIN, CSlider } from '../../../shared/ui/index.ts';

import type { AreaMode } from '../use-area-mode.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-area-size :area />` — the area mode's tip size (`c-slider`, px of the frame; a double click restores the frame's default). It
 * stands in the tools' row on the PC and, on the phone, in the place of the versions strip, where the bar has no room for it.
 */
const props = defineProps<{ area: AreaMode }>();
const { brush, defaultTip } = props.area;
</script>

<template>
  <c-slider
    v-model="brush"
    :label="t().area.brush"
    unit=" px"
    inset
    :min="BRUSH_MIN"
    :max="BRUSH_MAX"
    :default-value="defaultTip"
  />
</template>
