<script setup lang="ts">
import { ref, watch } from 'vue';

import { MEMORY_CAP_STEP_MB } from '@onart/contracts';

import { useDelayedCommit } from '../../../../shared/lib/index.ts';
import { CSlider } from '../../../../shared/ui/index.ts';

/**
 * `<c-cap-cell label="Виділена VRAM" :gb="12" :min-gb="2" :max-gb="24" @pick="…" />` — one memory ceiling of the studio as one `c-slider`: the
 * label inside left, the size inside right («12GB»), from the least a ceiling takes to the PC's whole amount, in 128 MB steps; a double
 * click or Backspace puts back the whole amount. A move is sent 300 ms after the last one (one `settings.set` per rest, not one per step,
 * since a change restarts an idle engine); `pick` carries the slider's value in GB and fires only for one that differs from `gb`.
 */
const props = defineProps<{
  label: string;
  /** The ceiling in force, in GB (the PC's whole amount while none is set). */
  gb: number;
  minGb: number;
  /** The PC's whole amount, in GB: the slider's end and its reset. */
  maxGb: number;
}>();
const emit = defineEmits<{ pick: [gb: number] }>();

/** The slider's step: the cap's step in GB. */
const STEP_GB = MEMORY_CAP_STEP_MB / 1024;

const draft = ref(props.gb);
const { schedule, pending } = useDelayedCommit<'cap'>(() => {
  if (draft.value !== props.gb) {
    emit('pick', draft.value);
  }
});

// a value changed elsewhere (the CLI, another tab) is followed unless a move of this slider is still waiting
watch(
  () => props.gb,
  (now) => {
    if (!pending('cap')) {
      draft.value = now;
    }
  },
);
watch(draft, () => {
  schedule('cap');
});
</script>

<template>
  <c-slider
    v-model="draft"
    :label="label"
    unit="GB"
    :min="minGb"
    :max="maxGb"
    :step="STEP_GB"
    :default-value="maxGb"
  />
</template>
