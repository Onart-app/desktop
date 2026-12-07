<script setup lang="ts">
import { computed, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CNoteLine } from '../../../shared/ui/index.ts';
import CFolderResult from '../c-folder-result/index.vue';
import { useChoiceGuard } from '../choice-guard.ts';
import { belowKinds } from '../folders-view.ts';

import type { Notes } from '../folders-view.ts';

/**
 * `<c-folder-notes :notes="notes" interactive placement="line" @move @only-new @retry @cancel />` — what a folder's row
 * says besides its path, one state at a time. The one-line states sit on the field's
 * label line (`placement="line"`, in the field's `facts` slot): short facts and a refusal (secondary tone, `role="alert"`). The rare multi-line states sit under the
 * value inside the row (`placement="below"`, the row grows, nothing is reserved): the choice once a new folder is picked while the
 * old one holds files («У старій теці 3,9GB» with «Почати з порожньої» unfilled and «Перенести» filled; a key already down when the
 * choice appears cannot answer it; «Черга не порожня» and a disabled «Перенести» while jobs run or wait), a running move (a 2 px
 * bar at the top and «Перенесення | 1,1 з 3,9GB | 28%» with «Зупинити») and a broken one (the cause, «Повторити»). A placement
 * draws only its own states and nothing at all otherwise; without a placement (the phone, which only reads, `interactive`
 * off: no button) both are drawn in one area. The parent places it.
 */
const props = withDefaults(
  defineProps<{
    notes: Notes;
    /** Buttons and the copy icon are drawn; the phone only reads. */
    interactive: boolean;
    /** Which states to draw: the label line's, the ones under the value, or (default) both. */
    placement?: 'line' | 'below' | 'all';
  }>(),
  { placement: 'all' },
);
const emit = defineEmits<{ move: []; 'only-new': []; retry: []; cancel: [] }>();

// the press that committed the folder is still down when the choice takes focus: it cannot answer the choice
const t = () => w().web.widgets.cSettingsFolders;
const guard = useChoiceGuard();
watch(
  () => props.notes.kind === 'choice',
  (on) => {
    if (on) {
      guard.arm();
    }
  },
  { flush: 'sync', immediate: true },
);

/** An answer of the choice, unless it is the click of a key that was already down when the choice appeared. */
function answer(event: MouseEvent, which: 'move' | 'only-new'): void {
  if (guard.blocks(event)) {
    return;
  }
  if (which === 'move') {
    emit('move');
  } else {
    emit('only-new');
  }
}

const below = computed(() => belowKinds.has(props.notes.kind));
/** Whether this placement has a state to draw now. */
const shown = computed(() => {
  const { notes, placement } = props;
  const line = (notes.kind === 'facts' && notes.parts.length > 0) || notes.kind === 'refusal';
  const under = below.value && (notes.kind !== 'choice' || props.interactive);
  return (placement !== 'below' && line) || (placement !== 'line' && under);
});
</script>

<template>
  <div
    v-if="shown"
    class="c-folder-notes"
    :class="{
      'c-folder-notes_line': placement === 'line',
      'c-folder-notes_below': placement === 'below',
    }"
    :data-kind="notes.kind"
    data-testid="folder-notes"
  >
    <c-note-line
      v-if="notes.kind === 'facts' && notes.parts.length > 0 && placement !== 'below'"
      :parts="notes.parts"
      :inline="placement === 'line'"
      data-testid="folder-facts"
    />
    <c-note-line
      v-else-if="notes.kind === 'refusal' && placement !== 'below'"
      strong
      :inline="placement === 'line'"
      role="alert"
      data-testid="folder-refusal"
    >
      {{ notes.text }}
    </c-note-line>
    <div
      v-else-if="notes.kind === 'choice' && interactive && placement !== 'line'"
      class="c-folder-notes__choice"
      data-folder-choice
      data-testid="folder-choice"
    >
      <span class="c-folder-notes__left" data-testid="folder-old">{{ notes.left }}</span>
      <span v-if="notes.busy" class="c-folder-notes__busy" role="status" data-testid="folder-busy">
        {{ t().queueBusy }}
      </span>
      <c-button
        compact
        quiet
        class="c-folder-notes__answer"
        data-testid="folder-only-new"
        @click="(event: MouseEvent) => answer(event, 'only-new')"
      >
        {{ t().startEmpty }}
      </c-button>
      <c-button
        compact
        :disabled="notes.busy"
        class="c-folder-notes__answer"
        data-testid="folder-move"
        @click="(event: MouseEvent) => answer(event, 'move')"
      >
        {{ t().move }}
      </c-button>
    </div>
    <c-folder-result
      v-else-if="(notes.kind === 'moving' || notes.kind === 'failed') && placement !== 'line'"
      :notes="notes"
      :interactive="interactive"
      @retry="emit('retry')"
      @cancel="emit('cancel')"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-folder-notes
  position: relative
  display: flex
  flex-direction: column
  min-width: 0
  +page-padding
  padding-block: 0

// on the label line: the field's `facts` slot places it and gives it the note look; it adds no box of its own
.c-folder-notes_line
  display: contents

// under the value, inside the row: the row (a flex column, 4 px gap) puts it 4 px below the value; the page's 12 px under it and its side inset
.c-folder-notes_below
  +page-padding
  padding-top: 0

// what stays in the old folder on the left, the two answers at the right edge; a narrow screen (the phone) puts the answers on a line of their own, their words whole
.c-folder-notes__choice
  +note-line
  flex-wrap: wrap
  align-items: center
  gap: space(2)

.c-folder-notes__left
  flex: 1 1 auto
  min-width: 0

.c-folder-notes__answer
  flex: none
  white-space: nowrap
</style>
