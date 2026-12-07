<script setup lang="ts">
import { computed } from 'vue';

import { MINUTES_UNIT } from '../../../shared/lib/index.ts';
import { CSlider } from '../../../shared/ui/index.ts';
import {
  IDLE_LIMIT,
  IDLE_STEPS,
  NEVER_STEP,
  NEVER_WORDS,
  minutesOfStep,
  stepOfMinutes,
} from '../memory-view.ts';

import type { IdleRange } from '../memory-view.ts';

/**
 * `<c-idle-cell label="У RAM після простою" :minutes="10" :range="range" :default-minutes="10" @pick="…" />` — one idle time of the
 * memory section as one `c-slider`: the label inside left, the value inside right («5m», «Ніколи»), resting on 1, 5, 10, 15, 30 and
 * 60 minutes and on «Ніколи» as its last step; a click types any whole number up to the longest time the setting takes, a double click
 * resets to `defaultMinutes`. The scale never changes; the other cell's time only bounds what may be picked (`range`): a time outside it goes
 * to the nearest end, and the slider stays put. `pick` carries
 * the minutes, `null` for «Ніколи», and fires only for a time that differs from `minutes`; it fires for every stop a drag crosses, so the one that
 * saves waits for the last (`useMemory`).
 */
const props = defineProps<{
  label: string;
  /** The idle time in force (the pressed one while a save is on its way); `null` is «Ніколи». */
  minutes: number | null;
  /** The ends of what the cell takes now (the other cell's time bounds it). */
  range: IdleRange;
  /** The time a reset puts back. */
  defaultMinutes: number;
}>();

const emit = defineEmits<{ pick: [minutes: number | null] }>();

/** The slider's value: a time kept outside the steps (typed, or set by an agent) shows between them. */
const value = computed({
  get: () => stepOfMinutes(props.minutes),
  set(step: number) {
    const minutes = minutesOfStep(step, props.range);
    if (minutes !== props.minutes) {
      emit('pick', minutes);
    }
  },
});
</script>

<template>
  <c-slider
    v-model="value"
    :label="label"
    :unit="MINUTES_UNIT"
    :min="IDLE_STEPS[0] ?? 1"
    :max="NEVER_STEP"
    :limit="IDLE_LIMIT"
    :stops="IDLE_STEPS"
    :stop-words="NEVER_WORDS"
    :default-value="defaultMinutes"
    loose
  />
</template>
