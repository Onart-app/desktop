<script setup lang="ts">
import { computed } from 'vue';

import { dayLabel } from '../group-labels.ts';

import type { DayHead } from '../day-heads.ts';

/**
 * `<c-gallery-day-head :head />` — the heading of a day in the gallery: «Сьогодні», «Вчора», «6 листопада». The rows of the day
 * before end above it. The gallery draws it at a fixed height and places it.
 */
const props = defineProps<{
  /** The day this heading opens. */
  head: DayHead;
}>();

const label = computed(() => dayLabel(props.head.at));
</script>

<template>
  <h2 class="c-gallery-day-head">{{ label }}</h2>
</template>

<style lang="sass" scoped>
.c-gallery-day-head
  margin: 0
  padding: 0 space(.5)
  +text(value)
</style>
