<script setup lang="ts">
/**
 * `<c-first-run-choice label="Провайдер" name="fal.ai">` + its control in the slot — a choice cell of the first run's screens, as «Хмарні моделі» draws a choice of a source: [its label over the
 * chosen name | the logo button at the cell's end], the button the slot's (`c-source-choice`). The cell stands on the window's one left line (no inset of its own at its start);
 * `line` closes it with a hairline when it is a row of its own. Both texts are cut with «…».
 */
defineProps<{
  /** The cell's label, above the chosen name. */
  label: string;
  /** The chosen name. */
  name: string;
  /** A hairline under the cell: it is a row of its own, not half of a row of cells. */
  line?: boolean;
}>();
</script>

<template>
  <div class="c-first-run-choice" :class="{ 'c-first-run-choice_line': line }">
    <div class="c-first-run-choice__text">
      <span class="c-first-run-choice__label">{{ label }}</span>
      <span class="c-first-run-choice__name">{{ name }}</span>
    </div>
    <slot />
  </div>
</template>

<style lang="sass" scoped>
// [label over name | the control]: 12 between the text and the control, 4 between its two lines
.c-first-run-choice
  display: grid
  grid-template-columns: minmax(0, 1fr) size(icon-btn)
  align-items: center
  column-gap: space(3)
  min-height: size(cell-min-h)
  padding: space(3) space(4) space(3) 0

.c-first-run-choice_line
  padding-right: 0
  +hairline(bottom)

.c-first-run-choice__text
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-first-run-choice__label
  +text(label, 2)
  +truncate

.c-first-run-choice__name
  +text(value)
  +truncate
</style>
