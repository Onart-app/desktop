<script setup lang="ts">
import { computed } from 'vue';

import { WIZARD_STEPS } from '../../../../entities/environment/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { firstRunStepName } from '../first-run-view.ts';

import type { WizardStep } from '../../../../entities/environment/index.ts';

/**
 * `<c-first-run-strip :step />` — the strip of the first run's steps, one line above the step's heading across the content width: three equal segments in the steps' order,
 * each a 2 px bar with its step's name under it. The current step's bar takes the accent and its name the first ink, the bars of the steps behind `text-ink(2)` (one tone quieter), the ones ahead the surface's track; the names of the others stand in the third ink. It only shows: no press, no focus (the foot's «Назад» is the way
 * back), and a screen reader reads it as one line, «крок N з 3: <name>».
 */
const props = defineProps<{ step: WizardStep }>();

const at = computed(() => WIZARD_STEPS.indexOf(props.step));
const label = computed(() =>
  w().web.pages.pSettings.firstRun.stepOf(
    at.value + 1,
    WIZARD_STEPS.length,
    firstRunStepName(props.step),
  ),
);
const state = (index: number): 'behind' | 'current' | 'ahead' =>
  index < at.value ? 'behind' : index === at.value ? 'current' : 'ahead';
</script>

<template>
  <ol class="c-first-run-strip" role="img" :aria-label="label" data-testid="first-run-strip">
    <li
      v-for="(id, index) in WIZARD_STEPS"
      :key="id"
      class="c-first-run-strip__step"
      :data-state="state(index)"
      :data-testid="`first-run-strip-${id}`"
    >
      <span class="c-first-run-strip__bar" />
      <span class="c-first-run-strip__name">{{ firstRunStepName(id) }}</span>
    </li>
  </ol>
</template>

<style lang="sass" scoped>
// three equal segments across the content width, the 8 px between them the gap of a block's own parts
.c-first-run-strip
  display: flex
  gap: space(2)
  margin: 0
  padding: 0
  list-style: none
  // it only shows: a press goes through it
  pointer-events: none
  user-select: none

.c-first-run-strip__step
  flex: 1 1 0
  min-width: 0

// the current step's bar is the accent, the ones behind it are lit one tone quieter, the ones ahead stay the track
.c-first-run-strip__bar
  display: block
  height: space(.5)
  border-radius: space(.5)
  +track

// the step's name under its bar: the current one in the first ink, the others in the third
.c-first-run-strip__name
  display: block
  margin-top: space(2)
  overflow: hidden
  text-overflow: ellipsis
  white-space: nowrap
  +text(label)
  color: text-ink(3)

.c-first-run-strip__step[data-state='current'] .c-first-run-strip__name
  +text(small-value)

.c-first-run-strip__step[data-state='behind'] .c-first-run-strip__bar
  background: text-ink(2)

.c-first-run-strip__step[data-state='current'] .c-first-run-strip__bar
  background: accent()
</style>
