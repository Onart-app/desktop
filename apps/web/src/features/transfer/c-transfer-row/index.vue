<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CFacts, CIcon, CProgress, CTooltip } from '../../../shared/ui/index.ts';

import type { TransferLine } from '../transfer-view.ts';

/**
 * `<c-transfer-row :title :facts :line :running :blocked :pc @export @import @stop />` — one row of «Перенести на інший ПК»: the title over its facts, and at the right «Експорт» and «Імпорт» (the PC's own: another
 * device reads the facts and nothing else). A running act (`running`) swaps both for «Зупинити» and draws under the row the bar with the bytes done of the total; a finished one leaves its line (saved, added, or why it
 * failed). `blocked` is the reason the studio would refuse the acts now: both stand disabled and the tooltip says it. The press emits the button itself, which the ask hangs from. The parent lists the rows.
 */
defineProps<{
  title: string;
  /** What the row holds, as short facts. */
  facts: readonly string[];
  /** What the last or running act says under the row. */
  line: TransferLine;
  /** An act of this row runs: its stop is drawn in place of the two buttons. */
  running: boolean;
  /** Why the acts cannot start now, or null. */
  blocked: string | null;
  /** The device is the PC itself: the buttons are drawn. */
  pc: boolean;
  /** Test id of the row; the buttons take it with `-export`, `-import`, `-stop`. */
  testId: string;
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
  <div class="c-transfer-row" :data-testid="testId">
    <div class="c-transfer-row__main">
      <span class="c-transfer-row__title">{{ title }}</span>
      <c-facts class="c-transfer-row__facts" :parts="facts" wrap />
    </div>
    <div v-if="pc" ref="acts" class="c-transfer-row__acts">
      <c-button v-if="running" compact quiet :data-testid="`${testId}-stop`" @click="emit('stop')">
        {{ words().stop }}
      </c-button>
      <template v-else>
        <c-button
          compact
          quiet
          :disabled="blocked !== null"
          :data-testid="`${testId}-export`"
          @click="emit('export', pressed($event))"
        >
          <c-icon name="save" />{{ words().exportAct }}
        </c-button>
        <c-button
          compact
          quiet
          :disabled="blocked !== null"
          :data-testid="`${testId}-import`"
          @click="emit('import', pressed($event))"
        >
          <c-icon name="imported" />{{ words().importAct }}
        </c-button>
        <c-tooltip v-if="blocked !== null" :target="acts" :text="blocked" />
      </template>
    </div>
    <div v-if="line.kind === 'progress'" class="c-transfer-row__more" role="status">
      <c-progress :value="line.value" :label="line.step" :data-testid="`${testId}-bar`" />
      <div class="c-transfer-row__progress">
        <span class="c-transfer-row__step">{{ line.step }}</span>
        <c-facts :parts="[line.figures, ...(line.percent === '' ? [] : [line.percent])]" />
      </div>
    </div>
    <div
      v-else-if="line.kind !== 'none'"
      class="c-transfer-row__more c-transfer-row__result"
      :role="line.kind === 'failed' ? 'alert' : 'status'"
      :data-testid="`${testId}-${line.kind}`"
    >
      <c-icon
        :class="line.kind === 'failed' ? 'c-transfer-row__bad' : 'c-transfer-row__good'"
        :name="line.kind === 'failed' ? 'alert' : 'check'"
      />
      <span class="c-transfer-row__text">{{ line.text }}</span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the title and its facts on the left, the acts on the right, the line of the last act across the row's foot
.c-transfer-row
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  align-items: center
  gap: space(2) space(3)
  min-width: 0
  // on the phone the acts stand under the title and its facts, so neither is cut or covered
  +phone
    grid-template-columns: minmax(0, 1fr)

.c-transfer-row__main
  display: flex
  flex-direction: column
  min-width: 0

.c-transfer-row__title
  +text(value)

.c-transfer-row__facts
  +text(label)

.c-transfer-row__acts
  display: flex
  align-items: center
  gap: space(2)

.c-transfer-row__more
  grid-column: 1 / -1
  display: flex
  flex-direction: column
  gap: space(2)

.c-transfer-row__progress
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +text(hint)

.c-transfer-row__step
  +tone(2)

.c-transfer-row__result
  flex-direction: row
  align-items: center
  gap: space(1)
  +text(label)

.c-transfer-row__text
  min-width: 0
  overflow-wrap: anywhere

.c-transfer-row__good
  flex: none
  color: signal(success)

.c-transfer-row__bad
  +alert-icon
</style>
