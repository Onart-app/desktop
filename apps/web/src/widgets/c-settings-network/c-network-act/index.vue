<script setup lang="ts">
import { CIconButton, CSettingRow } from '../../../shared/ui/index.ts';

import type { IconName } from '../../../shared/ui/index.ts';

/**
 * `<c-network-act title="Сертифікат студії" description="…" icon="download" label="Завантажити сертифікат" test-id="network-root" @act="…" />` — a row of the
 * «Мережа» section that is one act, not a switch: the title with its one-line description and one icon button at the end (the rights page's gear, the
 * root's download). `testId` names the row and `buttonTestId` its button. The `aside` slot holds a quiet text action that stands before the button (the root's «Як встановити»).
 * The parent places it in a `c-page-row`.
 */
defineProps<{
  title: string;
  description: string;
  icon: IconName;
  /** The button's accessible name and tooltip. */
  label: string;
  testId: string;
  buttonTestId: string;
}>();
defineEmits<{ act: [] }>();
</script>

<template>
  <c-setting-row :title="title" :description="description" :data-testid="testId">
    <slot name="aside" />
    <c-icon-button :icon="icon" :label="label" :data-testid="buttonTestId" @click="$emit('act')" />
  </c-setting-row>
</template>
