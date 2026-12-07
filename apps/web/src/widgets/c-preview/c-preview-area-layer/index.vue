<script setup lang="ts">
import { CMaskLayer } from '../../../shared/ui/index.ts';

import type { Point } from '../../../shared/lib/index.ts';
import type { MaskSurfaces, Size } from '../../../shared/ui/index.ts';
import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-area-layer :area :size :scale :to-image />` — the painted area in the viewer's `overlay` slot (the desktop stage's and the phone's):
 * the mask layer in the picture's own pixels, wearing the mode's tool (under the hand it shows no ring) and tip, shown while the mode is on and kept (hidden) when the user
 * leaves it, so the strokes survive. It hands the layer to the mode (`area.bindLayer`), which drives it and hears its steps (`area.onStep`).
 */
const props = defineProps<{
  area: AreaMode;
  /** The frame's pixel size. */
  size: Size;
  /** The picture's zoom (the slot's `scale`). */
  scale: number;
  /** The frame's pixel under a mouse event (the slot's `toImage`). */
  toImage: (event: MouseEvent) => Point | undefined;
  /** The surfaces the layer draws on; the canvas ones by default (a test gives fakes). */
  surfaces?: MaskSurfaces | undefined;
}>();

const { brush } = props.area;
</script>

<template>
  <c-mask-layer
    :key="area.layerKey.value"
    :ref="area.bindLayer"
    :size="size"
    :tool="area.paintTool.value"
    :kind="area.kind.value"
    v-model:brush="brush"
    :scale="scale"
    :to-image="toImage"
    :initial="area.initial.value"
    :shown="area.on.value"
    :hand="area.handing.value"
    :surfaces="surfaces"
    @step="area.onStep"
  />
</template>
