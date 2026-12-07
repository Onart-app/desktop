<script setup lang="ts">
import CLocalTypeSelect from '../c-local-type-select/index.vue';

/**
 * `<c-local-type-head />` — the head of a state that has no catalog head (the wait, the studio not answering, LoRA with no model): the type select alone, in the place and the
 * gutter the catalogs' head stands in, so the type can always be changed. The parent places it.
 */
</script>

<template>
  <div class="c-local-type-head">
    <c-local-type-select />
  </div>
</template>

<style lang="sass" scoped>
// the catalogs' head form: the section's gutter and the head's own gap above and below
.c-local-type-head
  display: flex
  padding: space(3) space(4)
</style>
