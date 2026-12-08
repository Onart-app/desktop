<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import {
  CButton,
  CDivider,
  CFacts,
  CField,
  CIcon,
  CNoteLine,
  CPageRow,
  CPopover,
} from '../../../shared/ui/index.ts';
import { useAskOpen } from '../use-ask-open.ts';

import type { ReportRow } from '../report-view.ts';

/**
 * `<c-report-ask :anchor :rows :sum :typed :ready :busy v-model:folder @confirm @close />` — the small window under «Експорт» of the support report. It lists what the file will hold before anything is written, in
 * the import ask's form: the head with its title and what the file never holds, then one plain row for each part (its name, its fact at the right, the names under it — the logs' parts, a cut one saying so in its place), then in a
 * browser tab on the PC the folder as a typed path (empty: Downloads), and the foot with the file's weight and the one primary button. There is nothing to choose: the list is the whole of it. The parent owns the act.
 */
defineProps<{
  anchor: HTMLElement | null;
  rows: readonly ReportRow[];
  /** The foot's facts: the file's weight. */
  sum: readonly string[];
  /** A browser tab on the PC: the folder is typed. */
  typed: boolean;
  /** The primary button can act now. */
  ready: boolean;
  busy: boolean;
}>();
const folder = defineModel<string>('folder', { required: true });
const emit = defineEmits<{ confirm: []; close: [] }>();

const words = () => w().web.features.transfer;
const open = useAskOpen(() => {
  emit('close');
});
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="anchor"
    :label="words().report.askTitle"
    :width="440"
    align="end"
  >
    <div class="c-report-ask" data-testid="report-ask">
      <div class="c-report-ask__head">
        <span class="c-report-ask__title">{{ words().report.askTitle }}</span>
        <c-facts class="c-report-ask__hint" :parts="[words().report.askHint]" wrap />
      </div>
      <c-divider />
      <div class="c-report-ask__parts">
        <div
          v-for="row in rows"
          :key="row.key"
          class="c-report-ask__plain"
          data-testid="report-part"
        >
          <span class="c-report-ask__name">{{ row.name }}</span>
          <c-facts class="c-report-ask__meta" :parts="row.meta" />
          <c-note-line v-if="row.names.length > 0" class="c-report-ask__names" :parts="row.names" />
        </div>
      </div>
      <c-page-row v-if="typed" :cells="1">
        <c-field
          v-model="folder"
          cell
          :label="words().ask.folder"
          :placeholder="words().ask.folderDefault"
          data-testid="report-folder"
        />
      </c-page-row>
      <c-divider />
      <div class="c-report-ask__foot">
        <c-facts class="c-report-ask__sum" :parts="sum" />
        <c-button
          compact
          :disabled="!ready"
          :busy="busy"
          data-popover-initial
          data-testid="report-confirm"
          @click="emit('confirm')"
        >
          <c-icon name="save" />{{ words().exportAct }}
        </c-button>
      </div>
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// the head, the list, the foot with the one primary button; every block stands on the page's insets, a hairline between
.c-report-ask
  display: flex
  flex-direction: column
  +top-bar-popover

.c-report-ask__head
  display: flex
  flex-direction: column
  +page-padding

.c-report-ask__title
  +text(value)

.c-report-ask__hint
  +text(hint)

// the rows touch, 32 high; the logs' names under their row, 4 below its line
.c-report-ask__plain
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  align-items: center
  gap: space(1) space(3)
  min-height: size(control-sm)
  --page-inset-x: #{space(4)}
  --page-inset-y: 0
  +page-padding

// the list's run: 8 above its first row and below its last, inside the hairlines that part it from the head and the foot (the rows keep the page's side inset)
.c-report-ask__parts
  display: flex
  flex-direction: column
  --page-inset-x: 0
  --page-inset-y: #{space(2)}
  +page-padding

.c-report-ask__names
  grid-column: 1 / -1

.c-report-ask__name
  min-width: 0
  +text(body)
  +truncate

.c-report-ask__meta
  +text(hint)
  font-variant-numeric: tabular-nums

.c-report-ask__foot
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +page-padding

.c-report-ask__sum
  +text(label)
</style>
