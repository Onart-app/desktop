<script setup lang="ts">
/**
 * `<c-agent-skeleton />` — what the «Агент» section draws while its first answer is on the way: the section's own rows as grey bars that
 * breathe (a label over a value, as the two cells of the first row and the rows under it), so the body is never bare. It takes the page's
 * insets like a row and carries no words; the section replaces it by the page at once when the answer arrives.
 */
const rows = 4;
</script>

<template>
  <div class="c-agent-skeleton" aria-hidden="true" data-testid="agent-skeleton">
    <div v-for="row in rows" :key="row" class="c-agent-skeleton__row">
      <span class="c-agent-skeleton__bar c-agent-skeleton__bar_label"></span>
      <span class="c-agent-skeleton__bar c-agent-skeleton__bar_value"></span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-skeleton
  display: flex
  flex-direction: column

// a row stands as a cell does: a small label over the value, on the page's insets
.c-agent-skeleton__row
  display: flex
  flex-direction: column
  gap: space(2)
  min-height: size(cell-min-h)
  +page-padding

.c-agent-skeleton__bar
  height: space(3)
  +squircle(sm)
  background: var(--track)
  --tile-pulse-to: var(--control)
  +animate(c-tile-pulse, pulse, infinite)

.c-agent-skeleton__bar_label
  width: size(icon-cell-w)

.c-agent-skeleton__bar_value
  width: size(agent-head-text-w)
</style>
