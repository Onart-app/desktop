<script setup lang="ts">
import { CDivider } from '../../../shared/ui/index.ts';

import type { InfoRow } from '../frame-info.ts';

/**
 * `<c-preview-parts :row />` — what a parameter row's value cell holds (`c-preview-meta`'s `dd`, a flex box): the
 * parts side by side with thin dividers (`inline`) or stacked lines.
 */
defineProps<{
  row: InfoRow;
}>();
</script>

<template>
  <template v-for="(part, i) in row.values" :key="i">
    <c-divider v-if="i > 0 && row.layout === 'inline'" variant="vertical" />
    <span class="c-preview-parts__part">{{ part }}</span>
  </template>
</template>

<style lang="sass" scoped>
.c-preview-parts__part
  min-width: 0
</style>
