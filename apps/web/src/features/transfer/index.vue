<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { CPageRow } from '../../shared/ui/index.ts';
import CTransferAsk from './c-transfer-ask/index.vue';
import CTransferCell from './c-transfer-cell/index.vue';
import { useTransfer } from './use-transfer.ts';

/**
 * `<c-transfer-block />` — «Перенести на інший ПК», the one row after the main block of «Дисковий простір»: two cells as «Мова | Тема» are, «Налаштування» (every setting and saved library, prompts included) and «Галерея»
 * (frames with their pictures, workspaces, collections, votes and comments), each its title, its state line, a running act's bar and «Експорт» with «Імпорт» (`c-transfer-cell`); a press opens its ask (`c-transfer-ask`).
 * The cells share the row's lines, so both kinds' acts stand level; on the phone they stack past an inset hairline. The settings acts end at once and leave a line; the gallery's run in the studio with the bytes done of the total
 * and «Зупинити», and leave their count or their failure; while one runs the other cell's acts wait. The acts are the PC's own: another device reads the cells' facts. The parent places the row.
 */
const transfer = useTransfer();
</script>

<template>
  <div class="c-transfer-block" data-testid="settings-transfer">
    <c-page-row
      :cells="2"
      class="c-transfer-block__row"
      role="group"
      :aria-label="w().web.features.transfer.title"
    >
      <c-transfer-cell
        v-for="cell in transfer.cells.value"
        :key="cell.key"
        :cell="cell"
        :pc="transfer.pc"
        @export="(anchor) => transfer.pressExport(`export-${cell.key}`, anchor)"
        @import="(anchor) => transfer.pressImport(`import-${cell.key}`, anchor)"
        @stop="transfer.stop()"
      />
    </c-page-row>
    <c-transfer-ask
      v-if="transfer.ask.value !== null"
      :ask="transfer.ask.value"
      :workspaces="transfer.workspaces.value"
      :ready="transfer.ready.value"
      @confirm="transfer.confirm()"
      @close="transfer.close()"
    />
  </div>
</template>

<style lang="sass" scoped>
// the four lines the two cells share (title, state line, a running act's bar, acts); the cells take them as a subgrid, each its own four stacked on the phone
.c-transfer-block__row
  grid-template-rows: repeat(4, auto)
</style>
