<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CSettingsGate, CStepper } from '../../../shared/ui/index.ts';
import { useZoom } from '../use-zoom.ts';

/**
 * The «Масштаб» row of the «Застосунок» section: the window's zoom as the parameters panel's count control (`c-stepper`) over the shell's own
 * steps: − and + are one step each, a typed number lands on the nearest step, and the value shown is the one the shell answered, never one the
 * page moved on its own (a slider here moved the page under its own pointer while it was dragged). The shell keeps the factor and the
 * row follows it, also when Ctrl+=, Ctrl+− or Ctrl+0 changed it. The stepper is a cell with the cells' insets of its own, so it stands beside «Дій в історії» as the second cell of its row, its word at the left and − · value · + at the right on one line (`row`). Drawn only where the shell zooms its window; the page places it.
 */
const zoom = useZoom();
const label = computed(() => w().web.widgets.cSettingsApp.zoom);
</script>

<template>
  <c-settings-gate
    v-if="zoom.pending.value || zoom.available.value"
    :pending="zoom.pending.value"
    :failed="false"
  >
    <c-stepper
      v-model="zoom.percent.value"
      :label="label"
      suffix="%"
      row
      :stops="zoom.stops.value"
      data-testid="app-zoom"
    />
  </c-settings-gate>
</template>
