<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CIcon, CProgress, CTooltip } from '../../../shared/ui/index.ts';
import CTransferLine from '../c-transfer-line/index.vue';

import type { TransferCell } from '../transfer-view.ts';

/**
 * `<c-transfer-cell :cell :pc @export @import @stop />` — one kind of «Перенести на інший ПК» read top down on one left line: its title, its state line (`c-transfer-line`), a running act's bar under it, then «Експорт» and «Імпорт»
 * (the PC's own: another device reads the facts and no acts). A running act puts «Зупинити» in the acts' place; a cell whose acts wait (`cell.blocked`) stands them disabled and the tooltip says why. The four parts are rows of the
 * row's grid (a subgrid), so the other kind's title, line and acts stand level with this one's whatever either line wraps to. The press emits the button itself, which the ask hangs from. The block lays the cells in one row.
 */
defineProps<{
  cell: TransferCell;
  /** The device is the PC itself: the acts are drawn. */
  pc: boolean;
}>();
const emit = defineEmits<{
  export: [anchor: HTMLElement];
  import: [anchor: HTMLElement];
  stop: [];
}>();

const words = () => w().web.features.transfer;
const acts = ref<HTMLElement | null>(null);
const pressed = (event: Event): HTMLElement => event.currentTarget as HTMLElement;
</script>

<template>
  <div class="c-transfer-cell" :data-testid="cell.testId">
    <span class="c-transfer-cell__title">{{ cell.title }}</span>
    <c-transfer-line class="c-transfer-cell__line" :cell="cell" />
    <c-progress
      v-if="cell.line.kind === 'progress'"
      class="c-transfer-cell__bar"
      :value="cell.line.value"
      :label="cell.line.step"
      :data-testid="`${cell.testId}-bar`"
    />
    <div v-if="pc" ref="acts" class="c-transfer-cell__acts">
      <c-button
        v-if="cell.running"
        compact
        quiet
        :data-testid="`${cell.testId}-stop`"
        @click="emit('stop')"
      >
        {{ words().stop }}
      </c-button>
      <template v-else>
        <c-button
          compact
          quiet
          :disabled="cell.blocked !== null"
          :data-testid="`${cell.testId}-export`"
          @click="emit('export', pressed($event))"
        >
          <c-icon name="save" />{{ words().exportAct }}
        </c-button>
        <c-button
          compact
          quiet
          :disabled="cell.blocked !== null"
          :data-testid="`${cell.testId}-import`"
          @click="emit('import', pressed($event))"
        >
          <c-icon name="imported" />{{ words().importAct }}
        </c-button>
        <c-tooltip v-if="cell.blocked !== null" :target="acts" :text="cell.blocked" />
      </template>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the cell spans the row's four rows (title, line, a running act's bar, acts) as a subgrid, on the page's insets: the title over its line 4
// apart (a name over its facts), the bar 8 under the line, the acts 12 under what stands above them (a step above the 8 between the two acts);
// the cells' hairline and inset part the cells. Each part keeps its row, so an absent bar leaves its row empty and the acts stay level.
.c-transfer-cell
  display: grid
  grid-row: span 4
  grid-template-rows: subgrid
  row-gap: 0
  min-width: 0
  box-sizing: border-box
  +page-padding

.c-transfer-cell__title
  +text(value)

.c-transfer-cell__line
  grid-row: 2
  min-width: 0
  +gap-above(1)

.c-transfer-cell__bar
  grid-row: 3
  +gap-above(2)

// the two acts on the text's left line: a quiet button hangs out by its own side padding, so its icon stands where the title starts
// (the hover layer reaches out past the line, as a row's does past its text)
.c-transfer-cell__acts
  grid-row: 4
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(2)
  +gap-above(3)
  +words-on-line(space(3))
</style>
