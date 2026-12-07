<script setup lang="ts">
import { reactive, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CROP_ANCHORS } from '../../../shared/lib/index.ts';
import { CField, CIcon, CIconButton } from '../../../shared/ui/index.ts';
import { pxPair } from '../crop-words.ts';

import type { CropAnchor } from '../../../shared/lib/index.ts';
import type { CropMode } from '../use-crop-mode.ts';

/** The tool's words, read in the current language. */
const t = () => w().web.widgets.cPreview.crop;

/**
 * `<c-preview-crop-panel :crop />` — the open part of the crop tool's floating bar, standing above its row: the frame's size now, the
 * width and the height typed in px (the link keeps the frame's shape, the panel's own icon and word), the 3×3 grid of the old picture's
 * place on the new canvas (the marked cell is the old picture; an arrow on each other cell shows where the canvas grows or shrinks) and what
 * the result will be and does («Домалюється», «Обріжеться», both or only a new scale; orange past the model's limits). The frame and the
 * fields are one state of the mode: typing moves the frame by the anchor, dragging the frame rewrites the fields. It reads and drives the
 * mode (`use-crop-mode.ts`), which does the rest.
 */
const props = defineProps<{ crop: CropMode }>();
const { state, anchor, locked, effect, past, size } = props.crop;

/** What a field shows while it is typed in: the digits as they stand, an empty or half-typed value included. */
const shown = reactive({
  width: String(state.value.frame.width),
  height: String(state.value.frame.height),
});

/** The two sides in the order of the row, each with the mode's act that types it. */
const SIDES = ['width', 'height'] as const;
const typeSide = { width: props.crop.typeWidth, height: props.crop.typeHeight };

watch(
  () => state.value.frame,
  (frame) => {
    for (const side of SIDES) {
      if (Number(shown[side]) !== frame[side]) {
        shown[side] = String(frame[side]);
      }
    }
  },
);

/** A typed value: a whole number of one px or more moves the frame; anything else waits for the next key. */
function typed(text: string, set: (value: number) => void): void {
  const value = Number(text);
  if (Number.isInteger(value) && value >= 1) {
    set(value);
  }
}

/** A field that is left shows what the frame is. */
function settle(): void {
  for (const side of SIDES) {
    shown[side] = String(state.value.frame[side]);
  }
}

/** The direction in degrees (0 east, clockwise) from the old picture's cell to `cell`; undefined for the cell itself. */
function arrowOf(cell: CropAnchor): number | undefined {
  // the nine places are laid out row by row
  const at = (name: CropAnchor): { x: number; y: number } => {
    const index = CROP_ANCHORS.indexOf(name);
    return { x: index % 3, y: Math.floor(index / 3) };
  };
  const from = at(anchor.value);
  const to = at(cell);
  if (from.x === to.x && from.y === to.y) {
    return undefined;
  }
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
}

/** What applying does, in a few words under «Буде». */
function effectWord(): string {
  const { grow, cut, scaled } = effect.value;
  if (grow && cut) {
    return t().growsAndCuts;
  }
  if (grow) {
    return t().grows;
  }
  if (cut) {
    return t().cuts;
  }
  return scaled ? t().scales : '';
}
</script>

<template>
  <div class="c-preview-crop-panel" data-testid="crop-panel">
    <div class="c-preview-crop-panel__now">
      <span class="c-preview-crop-panel__label">{{ t().now }}</span>
      <span class="c-preview-crop-panel__value" data-testid="crop-now">{{ pxPair(size) }}</span>
    </div>
    <div class="c-preview-crop-panel__fields">
      <template v-for="side in SIDES" :key="side">
        <c-icon-button
          v-if="side === 'height'"
          icon="link-off"
          :label="locked ? t().unlockRatio : t().lockRatio"
          :pressed="locked"
          bare
          data-testid="crop-link"
          @click="crop.toggleLock"
        />
        <c-field
          v-model="shown[side]"
          class="c-preview-crop-panel__field"
          :label="t()[side]"
          numeric
          cell
          :clearable="false"
          :data-testid="`crop-${side}`"
          @update:model-value="(value: string) => typed(value, typeSide[side])"
          @focusout="settle"
        >
          <template #trailing><span class="c-preview-crop-panel__unit">px</span></template>
        </c-field>
      </template>
    </div>
    <div class="c-preview-crop-panel__lower">
      <div class="c-preview-crop-panel__anchor" role="group" :aria-label="t().anchor">
        <button
          v-for="cell in CROP_ANCHORS"
          :key="cell"
          type="button"
          class="c-preview-crop-panel__cell"
          :class="{ 'c-preview-crop-panel__cell_here': cell === anchor }"
          :aria-pressed="cell === anchor"
          :aria-label="t().anchors[cell]"
          :title="t().anchors[cell]"
          :data-testid="`crop-anchor-${cell}`"
          @click="crop.setAnchor(cell)"
        >
          <c-icon
            v-if="arrowOf(cell) !== undefined"
            name="chevron-right"
            class="c-preview-crop-panel__arrow"
            :style="{ '--turn': `${String(arrowOf(cell))}deg` }"
          />
          <span v-else class="c-preview-crop-panel__mark" />
        </button>
      </div>
      <div class="c-preview-crop-panel__will">
        <span class="c-preview-crop-panel__label">{{ t().will }}</span>
        <span class="c-preview-crop-panel__value" data-testid="crop-will">{{
          pxPair(crop.state.value.frame)
        }}</span>
        <span
          class="c-preview-crop-panel__effect"
          :class="{ 'c-preview-crop-panel__effect_warn': past }"
          data-testid="crop-effect"
          >{{ past ? t().pastLimits : effectWord() }}</span
        >
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the open part of the bar: a column over the bar's row, with the bar's own 8 px inset at the sides
.c-preview-crop-panel
  display: flex
  flex-direction: column
  gap: space(3)
  min-width: size(slider-compact-w)
  +page-padding

.c-preview-crop-panel__now
  display: flex
  align-items: baseline
  justify-content: space-between
  gap: space(3)

.c-preview-crop-panel__label
  +text(label)

.c-preview-crop-panel__value
  +text(small-value)
  font-variant-numeric: tabular-nums
  white-space: nowrap

// width | link | height: the fields share the room, the link takes its own
.c-preview-crop-panel__fields
  display: grid
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)
  align-items: center
  gap: space(1)

.c-preview-crop-panel__unit
  +text(label)

.c-preview-crop-panel__lower
  display: flex
  align-items: flex-start
  justify-content: space-between
  gap: space(4)

// the 3×3 grid of the old picture's places: 32 px cells on the control fill
.c-preview-crop-panel__anchor
  display: grid
  grid-template-columns: repeat(3, size(control-sm))
  gap: space(1)

.c-preview-crop-panel__cell
  display: grid
  place-items: center
  width: size(control-sm)
  height: size(control-sm)
  +squircle(sm)
  +tone(2, icon)
  +can-hover
    &:hover
      background: var(--row-hover)
      +tone(1, icon)

.c-preview-crop-panel__cell_here
  background: var(--control)
  +tone(1, icon)

// the chevron points east; the cell turns it to where the canvas grows or shrinks from the old picture's place
.c-preview-crop-panel__arrow
  transform: rotate(var(--turn))

// the old picture's own place: a small filled square
.c-preview-crop-panel__mark
  width: space(3)
  height: space(3)
  border-radius: radius(xs)
  background: currentColor

.c-preview-crop-panel__will
  display: flex
  flex-direction: column
  align-items: flex-end
  gap: space(1)
  min-width: 0
  text-align: right

.c-preview-crop-panel__effect
  +text(label)

// past the model's limits the result is drawn smaller: orange warns
.c-preview-crop-panel__effect_warn
  color: #{signal(warning)}
</style>
