<script setup lang="ts">
import { computed } from 'vue';

/**
 * `<c-page-row :cells="2"><c-field cell … /><c-cell-select … /></c-page-row>` or `<c-page-row pair><c-slider … /><c-slider … /></c-page-row>` — a row of a `c-page`
 * (the page draws the hairline above it). With `cells` (1 to 4) the children are cells (`+cell`: `c-field cell`, `c-cell-select`, `c-address-cell`, `c-setting-row`): they
 * take the page's insets themselves and are divided by a vertical hairline, stacking on a narrow panel. Without it the row is a block: any component,
 * given the page's side inset and its 12 px above and below here, never a padding of its own; with `pair` two blocks stand in equal columns, 12 px apart, one below
 * the other on a narrow panel. With `list` the row is a run of lines (a `ul` of links, a list of credits) with no hairline between them: each line is a cell on the page's
 * side inset and a tighter vertical one (8), and the row adds the rest of the 12 above and below the run, so the run stands where a block would.
 */
const props = defineProps<{
  /** How many cells share the row; none makes the row a block. */
  cells?: 1 | 2 | 3 | 4 | undefined;
  /** A block of two controls in equal columns. */
  pair?: boolean | undefined;
  /** A run of lines that share one row, with no hairline between them. */
  list?: boolean | undefined;
}>();
defineOptions({ pageItem: true });

const kind = computed(() =>
  props.list === true ? 'list' : props.cells === undefined ? 'block' : `cells_${props.cells}`,
);
</script>

<template>
  <div class="c-page-row" :class="[`c-page-row_${kind}`, { 'c-page-row_pair': pair === true }]">
    <slot />
  </div>
</template>

<style lang="sass">
// not scoped: the hairlines between the cells select the cells, which are slot content of other scopes (`+cell-row` selects children)
.c-page-row_block
  +page-padding

// a run of lines: 8 above and below each line (read by the line's `+page-padding`), the row adds the 4 that bring the run to the page's 12
.c-page-row_list
  --page-inset-y: #{space(2)}
  padding-block: space(1)

.c-page-row_pair
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  gap: space(3)

+container-below(panel, panel-model)
  .c-page-row_pair
    grid-template-columns: minmax(0, 1fr)

.c-page-row_cells_2
  +cell-row(panel-model, 0)

.c-page-row_cells_3
  +cell-row(panel-model, 0, 3)

.c-page-row_cells_4
  +cell-row(panel-model, 0, 4)
</style>
