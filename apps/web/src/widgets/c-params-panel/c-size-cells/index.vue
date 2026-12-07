<script setup lang="ts">
import { useSizeControl } from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CIconButton, CSlider } from '../../../shared/ui/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Ширина | Висота»: the width and the height as the two-in-one sliders of «Кроки | Сила промту»
 * (label inside, value inside, drag, click to type, double-click resets to the profile's own size) with one
 * 32 px chain button between them, «Зафіксувати пропорції» — pressed = locked, the default. Locked, a slider
 * moves the other by the ratio and the sizes follow the chosen format and the profile's long side; unlocked,
 * each side moves on its own, within the model's `limits`, and the format tiles light no ratio. The row is
 * drawn only for a model that declares `limits`. The chain is `bare` (16 px icon, no fill in any state; pressed = the `link` icon, like the
 * seed lock) and stands on the column line between the sliders, which line up with «Кроки | Сила промту» below.
 * The row never stacks: the panel is never narrower than `panel-right-min`, where both sliders still fit. In an edit they stay and
 * show the size the studio gives the frame (`generate.size`, as the job will render it) until one is moved (`useSizeControl`); until the studio has answered, two empty tracks hold the place (no default is shown for a picture whose size is not known).
 * With a painted area on the base (`fixed`) they show the base's own width × height, disabled (`aria-disabled`, dimmed, focusable), the sliders and the chain each saying «Розмір задає ділянка» in their own tooltip.
 */
const { available, fixed, waiting, locked, width, height, spans, own, toggleLock, resetSide } =
  useSizeControl();
</script>

<template>
  <div
    v-if="available && own"
    class="c-size-cells"
    data-testid="size-cells"
    :aria-busy="waiting || undefined"
  >
    <template v-if="waiting">
      <span class="c-size-cells__width c-size-cells__wait" data-testid="size-wait" />
      <span class="c-size-cells__height c-size-cells__wait" />
    </template>
    <template v-else>
      <c-slider
        v-model="width"
        class="c-size-cells__width"
        :disabled="fixed"
        :reason="fixed ? w().common.sizeByArea : undefined"
        :label="t().width"
        unit=" px"
        :min="spans.width.min"
        :max="spans.width.max"
        :step="spans.width.step"
        :default-value="own.width"
        @reset="resetSide"
      />
      <c-icon-button
        class="c-size-cells__lock"
        :reason="fixed ? w().common.sizeByArea : undefined"
        icon="link-off"
        :label="locked ? t().unlockRatio : t().lockRatio"
        :pressed="locked"
        bare
        @click="toggleLock"
      />
      <c-slider
        v-model="height"
        class="c-size-cells__height"
        :disabled="fixed"
        :reason="fixed ? w().common.sizeByArea : undefined"
        :label="t().height"
        unit=" px"
        :min="spans.height.min"
        :max="spans.height.max"
        :step="spans.height.step"
        :default-value="own.height"
        @reset="resetSide"
      />
    </template>
  </div>
</template>

<style lang="sass" scoped>
// the sliders are 32 px and so is the chain: one height for the whole row (ui-controls). The row is laid on the
// tuning row's tracks: `1fr | 1fr` of the row box, each slider inset by the cell padding (space(4); the right one by
// --scroll-pad-end), so the slider edges equal «Кроки | Сила промту» at every width. The chain stands on the column
// line (the content's centre, the scroll gutter counted: `+cell-tracks`) over both tracks, taking no room of its own.
.c-size-cells
  --c-size-cells-line: calc(50% + (#{space(4)} - var(--scroll-pad-end, #{space(4)})) / 2)
  position: relative
  display: grid
  +cell-tracks
  align-items: center
  min-width: 0
  padding: space(3) 0
  +hairline(top)

.c-size-cells__width
  grid-area: 1 / 1
  margin: 0 space(4) 0 space(4)

.c-size-cells__height
  grid-area: 1 / 2
  margin: 0 var(--scroll-pad-end, #{space(4)}) 0 space(4)

// the empty track of a slider whose size is not known yet: the slider's own box, nothing drawn in it
.c-size-cells__wait
  height: row-h(slider)
  +squircle(sm)
  +track

.c-size-cells__lock
  position: absolute
  top: 50%
  left: var(--c-size-cells-line)
  transform: translate(-50%, -50%)
</style>
