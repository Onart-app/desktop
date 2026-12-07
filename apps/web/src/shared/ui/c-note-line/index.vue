<script setup lang="ts">
import CFacts from '../c-facts/index.vue';

/**
 * `<c-note-line :parts="['7,2 з 16,1GB', '≈ 12m']" />` or `<c-note-line strong role="alert">Тека не підходить</c-note-line>` —
 * one line of what a settings row says besides its path («Теки», «Тека даних»): short facts (`parts`, a `c-facts` that
 * wraps) or a sentence (the slot; give it `role="status"` for a state, `role="alert"` for a refusal). `strong` reads a
 * tone up (a refusal). `inline` is the line on the field's label line: the field's `facts` slot sets its look (tertiary,
 * right edge), so the line adds no height, size or colour of its own. Attributes (test ids, `role`) land on the line.
 * The parent places it.
 */
defineProps<{
  /** Short facts split by thin hairlines; without them the slot is the text. */
  parts?: readonly string[] | undefined;
  /** A tone up from the plain facts. */
  strong?: boolean;
  /** On the label line of a field. */
  inline?: boolean;
}>();
</script>

<template>
  <c-facts
    v-if="parts"
    class="c-note-line"
    :class="{ 'c-note-line_inline': inline }"
    :parts="parts"
    wrap
  />
  <p
    v-else
    class="c-note-line"
    :class="{ 'c-note-line_strong': strong, 'c-note-line_inline': inline }"
  >
    <slot />
  </p>
</template>

<style lang="sass" scoped>
.c-note-line
  +note-line

.c-note-line_inline
  min-height: 0
  font: inherit
  color: inherit

// a refusal reads a tone up from the plain facts
.c-note-line_strong
  +tone(2)
</style>
