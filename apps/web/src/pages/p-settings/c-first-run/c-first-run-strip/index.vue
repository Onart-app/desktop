<script setup lang="ts">
import { computed } from 'vue';

import { WIZARD_STEPS } from '../../../../entities/environment/index.ts';
import { firstRunStepName } from '../first-run-view.ts';

import type { WizardStep } from '../../../../entities/environment/index.ts';

/**
 * `<c-first-run-strip :step />` — the strip of the first run's steps, one line above the step's heading across the content width: three equal segments in the steps' order,
 * each a 2 px bar with its step's name under it. The current step's bar takes the accent and its name the first ink, the bars of the steps behind `text-ink(2)` (one tone quieter), the ones ahead the surface's track; the names of the others stand in the third ink. It only shows: no press, no focus (the foot's «Назад» is the way
 * back), and the current step says so to a screen reader.
 */
const props = defineProps<{ step: WizardStep }>();

const at = computed(() => WIZARD_STEPS.indexOf(props.step));
const state = (index: number): 'behind' | 'current' | 'ahead' =>
  index < at.value ? 'behind' : index === at.value ? 'current' : 'ahead';
</script>

<template>
  <ol class="c-first-run-strip" data-testid="first-run-strip">
    <li
      v-for="(id, index) in WIZARD_STEPS"
      :key="id"
      class="c-first-run-strip__step"
      :data-state="state(index)"
      :aria-current="state(index) === 'current' ? 'step' : undefined"
      :data-testid="`first-run-strip-${id}`"
    >
      <span class="c-first-run-strip__bar" />
      <span class="c-first-run-strip__name">{{ firstRunStepName(id) }}</span>
    </li>
  </ol>
</template>

<style lang="sass" scoped>
// three equal segments across the content width: 8 between them and 8 from a bar to its name, 24 below, a step above the 32 that parts the strip from the page's edge
// (equal while every name fits its share; a segment grows to its whole name where one would be cut, so a name always reads whole)
.c-first-run-strip
  display: grid
  grid-auto-flow: column
  grid-auto-columns: minmax(max-content, 1fr)
  gap: space(2)
  margin: 0 0 space(6)
  padding: 0
  list-style: none

.c-first-run-strip__step
  display: flex
  flex-direction: column
  gap: space(2)

.c-first-run-strip__bar
  display: block
  height: space(.5)
  border-radius: space(.5)
  +track

.c-first-run-strip__name
  +text(label)
  color: text-ink(3)
  white-space: nowrap

.c-first-run-strip__step[data-state='behind'] .c-first-run-strip__bar
  background: text-ink(2)

.c-first-run-strip__step[data-state='current'] .c-first-run-strip__bar
  background: accent()

.c-first-run-strip__step[data-state='current'] .c-first-run-strip__name
  +text(small-value)
</style>
