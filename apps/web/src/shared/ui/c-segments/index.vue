<script setup lang="ts">
import { computed } from 'vue';

/**
 * `<c-segments :parts="[{ kind: 'onart', share: 0.2 }, { kind: 'free', share: 0.8 }]" />` — a row of stretches that divide their line in proportion to their shares, a well's gap between them.
 * A part whose share is zero draws nothing. The parts carry no colour: each stretch is marked `data-kind` with its kind, and the parent that places the row
 * (its own track, padding and clipping, through a class on the same node) paints each kind and may round them (`:deep([data-kind='onart'])`). The row is decoration for the eye (the parent names what it shows).
 */
const props = defineProps<{
  /** The stretches left to right: what each is (the parent's name for it) and its share of the line, any scale. */
  parts: readonly { kind: string; share: number }[];
}>();

const shown = computed(() => props.parts.filter((part) => part.share > 0));
</script>

<template>
  <span class="c-segments">
    <span
      v-for="part in shown"
      :key="part.kind"
      class="c-segments__part"
      :data-kind="part.kind"
      :style="{ '--share': String(part.share) }"
    />
  </span>
</template>

<style lang="sass" scoped>
.c-segments
  display: flex
  gap: space(.5)

.c-segments__part
  display: block
  flex: var(--share) 1 0
  min-width: 0
</style>
