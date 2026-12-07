<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CButton, CFacts, CProgress } from '../../../shared/ui/index.ts';

import type { Notes } from '../folders-view.ts';

/**
 * `<c-folder-result :notes="notes" interactive @retry @cancel />` — the two states of a folder move under its field: running (a
 * bar and one line: what it does on the left, «1,1 з 3,9GB | 28%» on the right, then «Зупинити» while the folder in force has not
 * switched) and broken (the cause and «Повторити», disabled while jobs wait). A move that ends well or is stopped leaves nothing
 * here: the row returns to rest. Not `interactive` (the phone) it draws the same facts and no button. It is a fragment inside
 * `c-folder-notes`, which places it.
 */
defineProps<{
  notes: Extract<Notes, { kind: 'moving' | 'failed' }>;
  /** Buttons are drawn; the phone only reads. */
  interactive: boolean;
}>();
const emit = defineEmits<{ retry: []; cancel: [] }>();
const t = () => w().web.widgets.cSettingsFolders;
</script>

<template>
  <template v-if="notes.kind === 'moving'">
    <c-progress
      class="c-folder-result__bar"
      :value="notes.value"
      :label="t().moveProgress"
      data-testid="folder-bar"
    />
    <div class="c-folder-result__line c-folder-result__line_moving" role="status">
      <span class="c-folder-result__label" data-testid="folder-progress">{{ notes.label }}</span>
      <c-facts
        v-if="notes.figures.length > 0"
        class="c-folder-result__figures"
        :parts="notes.figures"
        data-testid="folder-figures"
      />
      <c-button
        v-if="interactive && notes.cancellable"
        compact
        quiet
        data-testid="folder-cancel"
        @click="emit('cancel')"
      >
        {{ w().common.stop }}
      </c-button>
    </div>
  </template>
  <div v-else class="c-folder-result__line c-folder-result__split">
    <p class="c-folder-result__reason" role="alert" data-testid="folder-failed">
      {{ notes.reason }}
    </p>
    <c-button
      v-if="interactive"
      compact
      quiet
      :disabled="notes.busy"
      data-testid="folder-retry"
      @click="emit('retry')"
    >
      {{ t().retry }}
    </c-button>
  </div>
</template>

<style lang="sass" scoped>
.c-folder-result__line
  +note-line

// the bar sits on the top edge of the area; the line below leaves room for it
.c-folder-result__bar
  position: absolute
  top: space(1)
  right: space(4)
  left: space(4)

// what it does on the left, the bytes and the percent at the right edge, «Зупинити» after them
.c-folder-result__line_moving
  flex-wrap: wrap
  align-items: center
  gap: space(1) space(3)
  padding-top: space(2)

.c-folder-result__label
  flex: 1 1 auto
  min-width: 0

.c-folder-result__figures
  flex: none
  align-items: center
  min-height: size(control-sm)

.c-folder-result__split
  justify-content: space-between
  gap: space(3)

.c-folder-result__reason
  min-width: 0
  +tone(2)
  +truncate
</style>
