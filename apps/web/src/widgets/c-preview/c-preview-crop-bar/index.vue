<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CButton, CIconButton } from '../../../shared/ui/index.ts';
import { pxPair } from '../crop-words.ts';
import CPreviewCropPanel from '../c-preview-crop-panel/index.vue';

import type { CropMode } from '../use-crop-mode.ts';

/**
 * `<c-preview-crop-bar :crop [stacked] />` — the crop tool's controls, in the viewer's one floating bar (the versions' place, bottom centre
 * over the picture). Collapsed it is one row: the frame's size said once («W × Hpx», what «Застосувати» will make), «Скасувати» (leaves the
 * tool, the picture is as it was) and «Застосувати», the primary, refused while nothing has changed (and while the studio does not answer);
 * its tooltip names the model that draws a margin. Under the pointer, on focus inside it, or after a tap on the size (the phone) it opens in
 * place (`c-preview-crop-panel`: the sizes, the link, the anchor, the result). Where the picture is enlarged past its own pixels with no
 * margin, «Застосувати» asks once in this row: «Перемалювати моделлю» or «Залишити як є». Every item stands in the row's one height (36);
 * the phone's `stacked` makes them a finger's targets (48). The keys are the area mode's (Esc leaves, Enter acts); the tooltips draw them
 * from the list. It reads and drives the mode (`use-crop-mode.ts`), which does the rest.
 */
const props = defineProps<{
  crop: CropMode;
  /** The items are a finger's targets (the phone). */
  stacked?: boolean;
}>();
const { busy, asking, refused, effect, grower, state } = props.crop;

const t = () => w().web.widgets.cPreview.crop;

const hovered = ref(false);
const focused = ref(false);
const tapped = ref(false);
const open = computed(() => hovered.value || focused.value || tapped.value);
const root = ref<HTMLElement | null>(null);

// the mode learns whether its sizes are up: Esc shuts them first and the tool stays with what was typed
watch(
  open,
  (up) => {
    props.crop.setPanelOpen(up);
  },
  { immediate: true },
);
watch(props.crop.panelShut, () => {
  hovered.value = false;
  focused.value = false;
  tapped.value = false;
  const inside = document.activeElement;
  if (inside instanceof HTMLElement && root.value?.contains(inside) === true) {
    inside.blur();
  }
});
onBeforeUnmount(() => {
  props.crop.setPanelOpen(false);
});

/** A mouse over the bar opens it; a finger does not (it taps the size). */
function enter(event: PointerEvent): void {
  hovered.value = event.pointerType !== 'touch';
}

/** The apply's tooltip where a margin is drawn: «Застосувати» and the model that draws it. */
const applyHint = computed(() =>
  effect.value.grow && grower.value !== null
    ? `${w().common.apply}\n${t().drawnBy(grower.value.name)}`
    : undefined,
);
</script>

<template>
  <div
    ref="root"
    class="c-preview-crop-bar"
    :class="{ 'c-preview-crop-bar_stacked': stacked }"
    data-testid="crop-bar"
    data-crop-bar
    @pointerenter="enter"
    @pointerleave="hovered = false"
    @focusin="focused = true"
    @focusout="focused = false"
  >
    <c-preview-crop-panel v-if="open" :crop="crop" />
    <div class="c-preview-crop-bar__row">
      <button
        type="button"
        class="c-preview-crop-bar__size"
        :aria-expanded="open"
        data-testid="crop-size"
        @click="tapped = !tapped"
      >
        {{ pxPair(state.frame) }}
      </button>
      <template v-if="asking">
        <span class="c-preview-crop-bar__ask">{{ t().enlarged }}</span>
        <c-button compact data-testid="crop-redraw" @click="crop.choose(true)">{{
          t().redraw
        }}</c-button>
        <c-button compact quiet data-testid="crop-keep" @click="crop.choose(false)">{{
          t().keep
        }}</c-button>
      </template>
      <c-icon-button
        icon="close"
        :label="w().common.cancel"
        :kbd="shortcutKeys('mask.leave')"
        data-testid="crop-cancel"
        @click="crop.leave"
      />
      <c-icon-button
        icon="check"
        :label="w().common.apply"
        :hint="applyHint"
        primary
        :busy="busy"
        :kbd="shortcutKeys('mask.done')"
        :reason="refused ?? undefined"
        data-testid="crop-apply"
        @click="crop.apply"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the bar's content is a column: the open part over the row; it grows upward from the bar's foot
.c-preview-crop-bar
  display: flex
  flex-direction: column
  align-items: stretch
  min-width: 0

// one row of the standard height: the size and the buttons all read it, centred
// it stays centred under the bar's axis, so its buttons do not move when the panel opens and the bar widens
.c-preview-crop-bar__row
  +row(slider)
  display: flex
  align-self: center
  align-items: center
  gap: space(1)
  min-width: 0

// a finger: the buttons are 48 px targets, the row as high
.c-preview-crop-bar_stacked
  --row-h: #{size(touch-target)}

// the bar's glass edge stands a step from the size (the buttons carry their own inset)
.c-preview-crop-bar__row::before
  content: ''
  width: space(1)

// the size is a button: a tap opens the bar on a finger
.c-preview-crop-bar__size
  +text(small-value)
  white-space: nowrap
  font-variant-numeric: tabular-nums
  height: var(--row-h)

.c-preview-crop-bar__ask
  +text(label)
  white-space: nowrap
</style>
