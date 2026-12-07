<script setup lang="ts">
import { waitsForModel } from '../../queue-labels.ts';

/**
 * `<c-queue-word :text />` — one word of a queue row's line. A job that waits for a model not in memory says
 * «чекає модель» as a link that opens the memory window (the verdicts: the queue offers no memory act of its own, only this
 * link); every other word is plain text. The link only says `memory`: the popover that holds the row closes itself first and
 * opens the window (one layer at a time).
 */
defineProps<{ text: string }>();

defineEmits<{
  /** The «чекає модель» link was pressed. */
  memory: [];
}>();
</script>

<template>
  <button
    v-if="text === waitsForModel()"
    class="c-queue-word"
    type="button"
    data-testid="queue-memory-link"
    @click.stop="$emit('memory')"
  >
    {{ text }}
  </button>
  <template v-else>{{ text }}</template>
</template>

<style lang="sass" scoped>
// the link wears the word's own look, brighter under the pointer, a ring on focus
.c-queue-word
  padding: 0
  border: 0
  background: none
  color: inherit
  font: inherit
  cursor: pointer
  +transition(color)
  +can-hover
    &:hover
      +tone(1)
  &:focus-visible
    +focus-ring
  // on the phone the touches above and below the word count, and the row keeps its height (the row clips the layer to itself)
  +touch-layer(lh(1), y)
</style>
