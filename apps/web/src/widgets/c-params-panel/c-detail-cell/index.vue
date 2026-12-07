<script setup lang="ts">
import { DETAIL_SMALL_SIDE, DETAIL_STRENGTH } from '@onart/contracts';
import { computed, ref } from 'vue';

import { useDraftStore } from '../../../features/compose/index.ts';
import { f, w } from '../../../shared/i18n/index.ts';
import { knobWord } from '../../../shared/lib/index.ts';
import { CSlider, CTooltip } from '../../../shared/ui/index.ts';

/**
 * `<c-detail-cell />` — the detail areas of the painted mask under the references zone: «Деталізація: N ділянок» and «Сила», how far each area
 * moves from its own pixels (`DETAIL_STRENGTH`: 0.2 to 0.8). The strength reads «Авто» and the request names none until he moves it (the
 * studio then picks by each area's size; the tooltip says how); once moved it is his value, and the slider's reset (double-click, Backspace)
 * puts «Авто» back. Drawn only while the draft's mask holds detail areas; the value belongs
 * to the mask (`draft.mask.detail`), so it goes where the mask goes and never outlives it. A mask that holds remove areas says how many above
 * it (`draft.mask.remove`), with no control of its own.
 */
const draft = useDraftStore();

const detail = computed(() => draft.mask?.detail);
const removing = computed(() => draft.mask?.remove);
const auto = computed(() => detail.value?.strength === undefined);
const value = computed({
  get: () => detail.value?.strength ?? DETAIL_STRENGTH.default,
  set: (strength: number) => {
    const { mask } = draft;
    if (mask?.detail !== undefined) {
      draft.mask = { ...mask, detail: { ...mask.detail, strength } };
    }
  },
});
/** The slider names the resting value «Авто» while no strength is set. */
const stopWords = computed(() =>
  auto.value ? { [DETAIL_STRENGTH.default]: w().web.widgets.cParamsPanel.detailAuto } : undefined,
);
const hint = computed(() =>
  auto.value
    ? w().web.widgets.cParamsPanel.detailAutoHint(
        f().decimal(DETAIL_STRENGTH.small),
        f().decimal(DETAIL_STRENGTH.default),
        f().decimal(DETAIL_SMALL_SIDE, 'px'),
      )
    : '',
);
const slider = ref<HTMLElement | null>(null);

/** Back to «Авто»: the mask keeps its areas and names no strength. */
function backToAuto(): void {
  const { mask } = draft;
  if (mask?.detail !== undefined) {
    draft.mask = { ...mask, detail: { areas: mask.detail.areas } };
  }
}
</script>

<template>
  <div
    v-if="detail !== undefined || removing !== undefined"
    class="c-detail-cell"
    data-testid="detail-cell"
  >
    <p v-if="removing" class="c-detail-cell__head" data-testid="remove-areas">
      {{ w().web.widgets.cParamsPanel.removeAreas(removing.areas) }}
    </p>
    <p v-if="detail" class="c-detail-cell__head" data-testid="detail-areas">
      {{ w().web.widgets.cParamsPanel.detailAreas(detail.areas) }}
    </p>
    <div v-if="detail" ref="slider">
      <c-slider
        v-model="value"
        :label="knobWord('strength')"
        :min="DETAIL_STRENGTH.min"
        :max="DETAIL_STRENGTH.max"
        :step="0.05"
        :default-value="DETAIL_STRENGTH.default"
        :notch="DETAIL_STRENGTH.default"
        :stop-words="stopWords"
        data-testid="detail-strength"
        @reset="backToAuto"
      />
      <c-tooltip :target="slider" :text="hint" />
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-detail-cell
  display: flex
  flex-direction: column
  gap: space(2)

// the head reads as the references' and the prompt's heads do: a label over its control
.c-detail-cell__head
  +text(label, 2)
</style>
