<script setup lang="ts">
import { CFacts, CIcon } from '../../../shared/ui/index.ts';

import type { TransferCell } from '../transfer-view.ts';

/**
 * `<c-transfer-line :cell />` — the second line of a kind of «Перенести на інший ПК», its state, in one place: what it holds at rest, the act and its figures while it runs, how the last act ended (a check for
 * saved or added, an alert for why it failed). A line that wraps keeps its last two facts together: never a lone size or percent. The line keeps its place, so the title's line and this one stand level with the other kind's.
 */
defineProps<{ cell: TransferCell }>();
</script>

<template>
  <c-facts
    v-if="cell.line.kind === 'none'"
    class="c-transfer-line"
    :parts="cell.facts"
    wrap
    :keep="2"
  />
  <c-facts
    v-else-if="cell.line.kind === 'progress'"
    class="c-transfer-line"
    role="status"
    :parts="[
      cell.line.step,
      cell.line.figures,
      ...(cell.line.percent === '' ? [] : [cell.line.percent]),
    ]"
    wrap
    :keep="2"
  />
  <span
    v-else
    class="c-transfer-line c-transfer-line_result"
    :role="cell.line.kind === 'failed' ? 'alert' : 'status'"
    :data-testid="`${cell.testId}-${cell.line.kind}`"
  >
    <c-icon
      :class="cell.line.kind === 'failed' ? 'c-transfer-line__bad' : 'c-transfer-line__good'"
      :name="cell.line.kind === 'failed' ? 'alert' : 'check'"
    />
    <span class="c-transfer-line__text">{{ cell.line.text }}</span>
  </span>
</template>

<style lang="sass" scoped>
.c-transfer-line
  +text(label)

// the outcome: its icon 4 before the words, which wrap (a long path takes the lines it needs)
.c-transfer-line_result
  display: flex
  align-items: center
  gap: space(1)

.c-transfer-line__text
  min-width: 0
  overflow-wrap: anywhere

.c-transfer-line__good
  flex: none
  color: signal(success)

.c-transfer-line__bad
  flex: none
  +alert-icon
</style>
