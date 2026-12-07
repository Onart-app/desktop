<script setup lang="ts">
import { onMounted, ref } from 'vue';

import {
  BRUSH_MAX,
  BRUSH_MIN,
  CIconButton,
  CImageStage,
  CMaskLayer,
  CSegmented,
  CSlider,
  defaultBrush,
} from '../../shared/ui/index.ts';

import type { MaskTool, ToolPhase } from '../../shared/ui/index.ts';

/**
 * `<mask-demo :src :painted :tool :phone :big />` — one state of the inpainting mask on the stage for the showcase: the mask layer in the
 * stage's overlay with the tools a viewer row will carry (a brush | eraser well, the tip's size, undo, redo, clear). `painted` starts
 * with a loop already drawn; `tool` is the tool it starts on; `phone` lays the stage in a phone's width; `big` makes the frame 2048 px square.
 */
const props = withDefaults(
  defineProps<{
    src: string;
    painted?: boolean;
    tool?: MaskTool;
    phone?: boolean;
    big?: boolean;
  }>(),
  { painted: false, tool: 'brush', phone: false, big: false },
);

/** A 3 : 2 frame, as the other showcase viewers have; `big` is a 2048 px square, the size the brush is hardest pressed at. */
const frame = props.big ? { width: 2048, height: 2048 } : { width: 1500, height: 1000 };
const TOOLS = [
  { value: 'brush', label: 'Пензель' },
  { value: 'eraser', label: 'Гумка' },
];
/** A loop around the middle of the frame, a stand-in for what the user would paint. */
const LOOP = Array.from({ length: 48 }, (_, one) => {
  const turn = (one / 47) * 2 * Math.PI;
  return { x: frame.width / 2 + 300 * Math.cos(turn), y: frame.height / 2 + 180 * Math.sin(turn) };
});

type MaskLayerHandle = InstanceType<typeof CMaskLayer>;
const layer = ref<MaskLayerHandle | null>(null);
const tool = ref<MaskTool>(props.tool);
const brush = ref(defaultBrush(frame));

// the layer makes its model as it mounts, before this component's own hook runs
onMounted(() => {
  if (props.painted) {
    layer.value?.paint({ tool: 'brush', size: 90, points: LOOP });
  }
});

function pick(value: string): void {
  tool.value = value === 'eraser' ? 'eraser' : 'brush';
}

function route(phase: ToolPhase, event: PointerEvent): void {
  layer.value?.pointer(phase, event);
}
</script>

<template>
  <div class="p-kit-mask">
    <div class="p-kit-mask__bar">
      <c-segmented :model-value="tool" label="Знаряддя" :options="TOOLS" @pick="pick" />
      <c-slider
        v-model="brush"
        class="p-kit-mask__size"
        label="Пензель"
        unit=" px"
        :min="BRUSH_MIN"
        :max="BRUSH_MAX"
        :default-value="defaultBrush(frame)"
      />
      <c-icon-button
        icon="revert"
        label="Скасувати"
        :disabled="!layer?.canUndo"
        @click="layer?.undo()"
      />
      <c-icon-button
        icon="redo"
        label="Повернути"
        :disabled="!layer?.canRedo"
        @click="layer?.redo()"
      />
      <c-icon-button
        icon="close"
        label="Очистити"
        :disabled="layer?.empty !== false"
        @click="layer?.clear()"
      />
    </div>
    <div class="p-kit-mask__stage" :class="{ 'p-kit-mask__stage_phone': phone }">
      <c-image-stage
        :item-key="`kit-mask-${String(painted)}-${String(phone)}-${String(big)}`"
        :src="src"
        :size="frame"
        counter=""
        :has-previous="false"
        :has-next="false"
        tool
        @tool="route"
      >
        <template #overlay="{ scale, toImage }">
          <c-mask-layer
            ref="layer"
            :size="frame"
            :tool="tool"
            v-model:brush="brush"
            :scale="scale"
            :to-image="toImage"
          />
        </template>
      </c-image-stage>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.p-kit-mask__bar
  display: flex
  +row(control-md)
  gap: space(2)
  padding-bottom: space(2)

.p-kit-mask__size
  flex: 1 1 0
  min-width: size(slider-compact-min-w)

// the stage fills the box it stands in, as the other showcase viewers do
.p-kit-mask__stage
  +viewer-box

// the phone form in a phone's width
.p-kit-mask__stage_phone
  width: size(confirm-w)
  max-width: 100%
</style>
