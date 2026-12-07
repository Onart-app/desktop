<script setup lang="ts">
import { computed } from 'vue';

import {
  COUNT_RANGE,
  makesOneFrame,
  useComposer,
  useDraftStore,
  useSizeControl,
} from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CSegmented, CStepper, ratioIconName } from '../../../shared/ui/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Співвідношення сторін | Кількість»: one row of two columns, 60 / 40, with no visible label (the
 * tiles' group and the stepper keep their accessible names). Left, Google Flow's aspect tiles: a proportion icon over the ratio, the
 * model's own ratios among the five presets, widest to tallest. Right, the stepper − ×2 + centred in the column, level with the tiles' middle
 * (typed or stepped by the wheel and ↑ / ↓, 1 to 8). The tiles light no ratio while the width and height are unlocked or hold a
 * ratio of their own; pressing one (also the lit one) changes the shape on the sliders' long side and locks again; in an
 * edit the tile of the base's own shape is lit until another is pressed; the tiles act as outside an edit. The size is the
 * sliders' alone (`useSizeControl`). The row is 54 px and never stacks (the panel is never narrower than
 * `panel-right-min`). With a painted area on the base the format column stands still (`fixed`: lit with the base's ratio, the rest
 * disabled — `aria-disabled`, focusable), each disabled control saying «Розмір задає ділянка» in its own tooltip. An edit (the base on, with
 * or without an area) makes one frame (`makesOneFrame`): the stepper is disabled at 1 and says so, and the draft keeps its own count for later.
 */
const composer = useComposer();
const draft = useDraftStore();
const { lit, chooseAspect, fixed } = useSizeControl();
const oneFrame = computed(() => makesOneFrame(draft));

const options = computed(() =>
  (composer.info.value?.aspects ?? []).map((ratio) => {
    const icon = ratioIconName(ratio);
    return {
      value: ratio,
      label: ratio,
      ...(icon === undefined ? {} : { icon }),
      ...(fixed.value ? { disabled: true, hint: w().common.sizeByArea } : {}),
    };
  }),
);
</script>

<template>
  <div v-if="composer.info.value" class="c-format-cells">
    <div class="c-format-cells__format">
      <div class="c-format-cells__tiles">
        <c-segmented
          :model-value="lit"
          :label="w().common.aspectRatio"
          layout="tiles"
          :options="options"
          @pick="chooseAspect"
        />
      </div>
    </div>
    <c-stepper
      :model-value="oneFrame ? 1 : draft.count"
      class="c-format-cells__count"
      :disabled="oneFrame"
      :hint="t().editOneFrame"
      @update:model-value="(value) => (draft.count = value)"
      :label="t().count"
      :min="COUNT_RANGE.min"
      :max="COUNT_RANGE.max"
      :less-label="t().fewer"
      :more-label="t().more"
      prefix="×"
      bare
    />
  </div>
</template>

<style lang="sass" scoped>
.c-format-cells
  display: grid
  grid-template-columns: minmax(0, 6fr) minmax(0, 4fr)
  min-width: 0

// the format column: the tiles alone, 48 px tall (the xl step) between the 4 px paddings, so the row is 56 px; the content stands in the middle of
// the column both ways (the column is as tall as the row, the paddings are equal)
.c-format-cells__format
  display: flex
  flex-direction: column
  justify-content: center
  min-width: 0
  padding: space(1) space(4)

// the tiles
.c-format-cells__tiles
  display: grid
  min-width: 0

// the count column: the stepper's line is centred in the column's width and height (equal paddings, no cell minimum, so the row is
// the tiles' height); the parent's class in front outranks the stepper's scoped rule
.c-format-cells .c-format-cells__count
  min-height: 0
  padding: space(1) var(--scroll-pad-end, #{space(4)})
  +hairline(left)
</style>
