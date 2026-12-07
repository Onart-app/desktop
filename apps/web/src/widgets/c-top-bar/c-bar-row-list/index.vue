<script setup lang="ts">
import { CDivider, CEmptyState } from '../../../shared/ui/index.ts';
import CHistoryRow from '../c-history-popover/c-history-row/index.vue';

import type { IconName } from '../../../shared/ui/index.ts';
import type { HistoryRowView } from '../history-labels.ts';

/**
 * `<c-bar-row-list :rows initial icon text test-stem @flip @pick />` — what the action history and the notifications draw under
 * their head: a hairline across the popover (not on the phone, whose head draws it) and the rows as `c-history-row`s (newest first), or with no rows the empty state alone
 * (`icon` over `text`). The row named by `initial` carries `data-popover-initial-key`: an opening by key puts the focus there, a press opens onto the panel (no ring).
 * The rows scroll inside the block; the parent places it with a class on the same node (a flex item that may shrink) and owns the
 * keys. `flip` is the right box of a row, `pick` the left one, both with the row.
 */
defineProps<{
  rows: readonly HistoryRowView[];
  /** The key of the row that takes the focus on opening; none: no row. */
  initial: string | null;
  /** The empty state's icon. */
  icon: IconName;
  /** The empty state's words. */
  text: string;
  /** The stem of the test ids: `<stem>-list` for the rows, `<stem>-empty` for the empty state. */
  testStem: string;
}>();
const emit = defineEmits<{
  flip: [row: HistoryRowView];
  pick: [row: HistoryRowView];
}>();
</script>

<template>
  <div class="c-bar-row-list">
    <c-empty-state
      v-if="rows.length === 0"
      :icon="icon"
      :text="text"
      :data-testid="`${testStem}-empty`"
    />
    <template v-else>
      <c-divider class="c-bar-row-list__rule" />
      <ul class="c-bar-row-list__rows" role="list" :data-testid="`${testStem}-list`">
        <c-history-row
          v-for="row in rows"
          :key="row.key"
          :view="row"
          :data-popover-initial-key="row.key === initial ? '' : undefined"
          @flip="emit('flip', row)"
          @pick="emit('pick', row)"
        />
      </ul>
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-bar-row-list
  display: flex
  flex-direction: column

// across the popover, to its edges, as the queue's
.c-bar-row-list__rule
  +top-bar-popover(rule)
  // the phone's head has its own hairline under it
  +phone
    display: none

.c-bar-row-list__rows
  flex: 1 1 auto
  min-height: 0
  overflow-y: auto
  overscroll-behavior: contain
  +stable-gutter
</style>
