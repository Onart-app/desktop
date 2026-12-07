<script setup lang="ts">
/**
 * `<c-root-steps-list :steps [padded] />` — the numbered steps that make a device trust the studio's root: the number keeps its own column, a long
 * step wraps under its own text. `padded` stands the steps on a page's insets (a row of a `c-page`); without it they sit tight with a gap, as in the install guide.
 * Attributes (a test id) fall on the list.
 */
defineProps<{ steps: readonly string[]; padded?: boolean | undefined }>();
</script>

<template>
  <ol class="c-root-steps-list" :class="{ 'c-root-steps-list_padded': padded }">
    <li v-for="(step, index) in steps" :key="step" class="c-root-steps-list__step">
      <span class="c-root-steps-list__number">{{ index + 1 }}</span>
      <span>{{ step }}</span>
    </li>
  </ol>
</template>

<style lang="sass" scoped>
.c-root-steps-list
  display: flex
  flex-direction: column
  gap: space(2)
  margin: 0
  padding: 0
  list-style: none

.c-root-steps-list_padded
  gap: 0

.c-root-steps-list__step
  display: grid
  grid-template-columns: size(icon-btn) minmax(0, 1fr)
  align-items: start
  +text(body)

.c-root-steps-list_padded .c-root-steps-list__step
  +page-padding

.c-root-steps-list__number
  +text(body, 3)
</style>
