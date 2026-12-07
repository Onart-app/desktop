<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import CTransferAsk from './c-transfer-ask/index.vue';
import CTransferRow from './c-transfer-row/index.vue';
import { useTransfer } from './use-transfer.ts';

/**
 * `<c-transfer-block />` — «Перенести на інший ПК», the block under «Можна звільнити» in «Дисковий простір»: two rows, «Налаштування» (every setting and saved library, prompts included) and «Галерея» (frames with their pictures, workspaces,
 * collections, votes and comments), each with «Експорт» and «Імпорт» (`c-transfer-row`); a press opens its ask (`c-transfer-ask`). The settings acts end at once and leave a line under the row; the gallery's run in the studio
 * with the bytes done of the total and «Зупинити», and leave their count or their failure under it. The acts are the PC's own: another device reads the rows' facts. The parent places the block (`c-disk-head`'s `transfer` slot).
 */
const transfer = useTransfer();
const words = () => w().web.features.transfer;
</script>

<template>
  <section class="c-transfer-block" data-testid="settings-transfer">
    <span class="c-transfer-block__label">{{ words().title }}</span>
    <c-transfer-row
      test-id="transfer-settings"
      :title="words().settings.title"
      :facts="[words().settings.sub]"
      :line="transfer.settingsLine.value"
      :running="false"
      :blocked="null"
      :pc="transfer.pc"
      @export="(anchor) => transfer.pressExport('export-settings', anchor)"
      @import="(anchor) => transfer.pressImport('import-settings', anchor)"
    />
    <c-transfer-row
      test-id="transfer-gallery"
      :title="words().gallery.title"
      :facts="transfer.facts.value.length > 0 ? transfer.facts.value : [words().ask.galleryHint]"
      :line="transfer.line.value"
      :running="transfer.running.value"
      :blocked="transfer.blocked.value"
      :pc="transfer.pc"
      @export="(anchor) => transfer.pressExport('export-gallery', anchor)"
      @import="(anchor) => transfer.pressImport('import-gallery', anchor)"
      @stop="transfer.stop()"
    />
    <c-transfer-ask
      v-if="transfer.ask.value !== null"
      :ask="transfer.ask.value"
      :workspaces="transfer.workspaces.value"
      :ready="transfer.ready.value"
      @confirm="transfer.confirm()"
      @close="transfer.close()"
    />
  </section>
</template>

<style lang="sass" scoped>
// the label over the two rows; the block stands on the head's page insets
.c-transfer-block
  display: flex
  flex-direction: column
  gap: space(3)
  +page-padding

.c-transfer-block__label
  +text(label)
</style>
