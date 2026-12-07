<script setup lang="ts">
import { ref } from 'vue';

import CPreviewAreaLayer from '../c-preview-area-layer/index.vue';
import CPreviewBoxesLayer from '../c-preview-boxes-layer/index.vue';
import CPreviewCropLayer from '../c-preview-crop-layer/index.vue';

import type { Point } from '../../../shared/lib/index.ts';
import type { MaskSurfaces, Size, ToolPhase } from '../../../shared/ui/index.ts';
import type { AreaMode } from '../use-area-mode.ts';
import type { CropMode } from '../use-crop-mode.ts';

/**
 * `<c-preview-layers :area :crop :size :scale :to-image />` — what the viewer lays over the picture, in the stage's and the phone's `overlay`
 * slot: the area mode's painted area (mounted once the mode was entered on the frame, hidden when the user leaves it) and the crop mode's
 * frame (only while the mode is on), and the area mode's layout boxes while it is on (`boxesPointer` passes the stage's `tool` events to them on the
 * boxes tool, `cropPointer` to the crop rectangle).
 */
defineProps<{
  area: AreaMode;
  crop: CropMode;
  /** The frame's pixel size. */
  size: Size;
  /** The frame's picture file (the crop tool draws it once the picture moves). */
  src: string;
  /** The picture's zoom (the slot's `scale`). */
  scale: number;
  /** The frame's pixel under a mouse event (the slot's `toImage`). */
  toImage: (event: MouseEvent) => Point | undefined;
  /** The surfaces the area layer draws on; the canvas ones by default (a test gives fakes). */
  surfaces?: MaskSurfaces | undefined;
  /** The phone: the box's card is a sheet. */
  phone?: boolean;
}>();

const cropLayer = ref<InstanceType<typeof CPreviewCropLayer> | null>(null);
const boxesLayer = ref<InstanceType<typeof CPreviewBoxesLayer> | null>(null);

defineExpose({
  /** The stage's `tool` event, for the layout boxes. */
  boxesPointer: (phase: ToolPhase, event: PointerEvent): void => {
    boxesLayer.value?.pointer(phase, event);
  },
  /** The stage's `tool` event, for the crop frame. */
  cropPointer: (phase: ToolPhase, event: PointerEvent): void => {
    cropLayer.value?.pointer(phase, event);
  },
});
</script>

<template>
  <c-preview-area-layer
    v-if="area.started.value"
    :area="area"
    :size="size"
    :scale="scale"
    :to-image="toImage"
    :surfaces="surfaces"
  />
  <c-preview-boxes-layer
    v-if="area.on.value && area.boxLimit.value > 0"
    ref="boxesLayer"
    :area="area"
    :size="size"
    :scale="scale"
    :to-image="toImage"
    :sheet="phone"
  />
  <c-preview-crop-layer
    v-if="crop.on.value"
    ref="cropLayer"
    :state="crop.state.value"
    :size="size"
    :scale="scale"
    :to-image="toImage"
    :src="src"
    :grow="crop.canGrow.value"
    :touch="phone"
    @update:state="crop.setState"
    @blocked="crop.blocked"
  />
</template>
