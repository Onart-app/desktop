<script setup lang="ts">
import { computed } from 'vue';

import {
  knobCellsOf,
  knobRowsOf,
  useComposer,
  useDraftStore,
  withKnob,
} from '../../../features/compose/index.ts';
import CKnobCell from '../c-knob-cell/index.vue';

import type { KnobCell } from '../../../features/compose/index.ts';
import type { KnobValue } from '@onart/contracts';

/**
 * The model's own knobs in «Детальніше» → «Зображення», after the sampler and scheduler: whatever the model's graph holds
 * that a request may set (`ModelInfo.knobs`: «Зсув», «Напрямна»), drawn with no code per model. Sliders go two per row (an odd one
 * spans), a select or a switch a row of its own; the engine's «advanced» inputs come last, with no second disclosure. A value moved
 * off the knob's default is kept in the draft (`draft.params`) and rides the request; one put back is no departure. The picked mode's own
 * list of knobs (a joined mode's graph may lack some) narrows what is drawn. A model with no knob draws nothing here.
 */
const composer = useComposer();
const draft = useDraftStore();

const rows = computed(() =>
  composer.info.value === undefined
    ? []
    : knobRowsOf(knobCellsOf(composer.info.value, draft.params, composer.mode.value?.mode)),
);

function set(cell: KnobCell, value: KnobValue): void {
  draft.params = withKnob(draft.params, cell.knob, value);
}
</script>

<template>
  <div v-if="rows.length > 0" class="c-model-knobs">
    <div
      v-for="row in rows"
      :key="row[0]?.knob.name"
      class="c-model-knobs__row"
      :class="{ 'c-model-knobs__row_single': row.length === 1 }"
    >
      <div
        v-for="(cell, at) in row"
        :key="cell.knob.name"
        class="c-model-knobs__cell"
        :class="{
          'c-model-knobs__cell_next': at > 0,
          'c-model-knobs__cell_own': cell.knob.kind !== 'number',
        }"
      >
        <c-knob-cell
          :knob="cell.knob"
          :label="cell.label"
          :value="cell.value"
          @set="(value) => set(cell, value)"
        />
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-model-knobs
  min-width: 0

.c-model-knobs__row
  display: grid
  +cell-tracks
  +hairline(top)

.c-model-knobs__row_single
  grid-template-columns: minmax(0, 1fr)

// a slider fills its cell at the panel's own padding; the cell at the body's right edge ends where the other sections' controls end
.c-model-knobs__cell
  min-width: 0
  padding: space(3) space(4)
  &:last-child
    padding-right: var(--scroll-pad-end, #{space(4)})

// the column line is a layer of the cell, not its paint (as in the tuning row)
.c-model-knobs__cell_next
  position: relative
  &::before
    content: ''
    position: absolute
    top: 0
    bottom: 0
    left: 0
    width: size(hairline)
    background: var(--line)

// a select or a switch row is a cell of its own: its padding and hover layer run to the track's edges (the switch's own padding is the cell's)
.c-model-knobs__cell_own.c-model-knobs__cell
  padding: 0
  &:last-child
    padding-right: 0
  :deep(.c-cell-select)
    padding-right: var(--scroll-pad-end, #{space(4)})
</style>
