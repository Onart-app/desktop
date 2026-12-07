<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { ref, watch } from 'vue';

import { useDelayedCommit } from '../../../shared/lib/index.ts';
import { CSlider } from '../../../shared/ui/index.ts';

/**
 * `<c-layers-cell :count="32" :layers="12" @pick="…" />` — the assistant's «Частково» as one `c-slider`: the label inside left, how many of the
 * model's `count` layers sit on the card inside right («12 з 32»), from 0 to the count its header gives, a whole number each. A move is
 * sent 300 ms after the last one (one `settings.set`, so one restart mark of the server, not one per step); a double click puts all the layers
 * back on the card. `pick` carries the number and fires only for one that differs from `layers`.
 */
const t = () => w().web.widgets.cSettingsMemory;
const props = defineProps<{
  /** How many layers the model has (its header's block count). */
  count: number;
  /** The layers on the card in force. */
  layers: number;
}>();
const emit = defineEmits<{ pick: [layers: number] }>();

const draft = ref(props.layers);
const { schedule, pending } = useDelayedCommit<'layers'>(() => {
  if (draft.value !== props.layers) {
    emit('pick', draft.value);
  }
});

// a value changed elsewhere (the CLI, another tab) is followed unless a move of this slider is still waiting
watch(
  () => props.layers,
  (now) => {
    if (!pending('layers')) {
      draft.value = now;
    }
  },
);
watch(draft, () => {
  schedule('layers');
});
</script>

<template>
  <c-slider
    v-model="draft"
    :label="t().layers"
    :unit="t().layersUnit(count)"
    :min="0"
    :max="count"
    :step="1"
    :default-value="count"
  />
</template>
