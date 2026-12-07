<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CNoteLine } from '../../../shared/ui/index.ts';

import type { DataNote } from '../app-view.ts';

/**
 * `<c-app-note :note="note" placement="line" @confirm @cancel />` — what the «Тека даних» row says besides its path,
 * one state at a time. The one-line states sit on the field's label line (`placement="line"`, in its `facts` slot): short facts
 * («Задано під час запуску»), a status («Перевірка…», «Перезапуск…») and a refusal (secondary tone, `role="alert"`). The confirm sits
 * under the value inside the row (`placement="below"`, the row grows): [Відкрити (3 проєкти)] [Скасувати] «Onart
 * перезапуститься» (the folder is in the field above; «Черга не порожня» replaces the fact and disables «Відкрити»). A placement
 * draws only its own states and nothing at all otherwise: no line is reserved. The parent places it.
 */
const props = defineProps<{
  note: DataNote;
  placement: 'line' | 'below';
}>();
const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();

const busy = computed(() => w().web.widgets.cSettingsApp.dataFolder.busy);

/** Whether this placement has a state to draw now. */
const shown = computed(() =>
  props.placement === 'below'
    ? props.note.kind === 'confirm'
    : props.note.kind !== 'empty' && props.note.kind !== 'confirm',
);
</script>

<template>
  <div
    v-if="shown"
    class="c-app-note"
    :class="`c-app-note_${placement}`"
    :data-kind="note.kind"
    data-testid="app-data-note"
  >
    <c-note-line
      v-if="note.kind === 'facts'"
      :parts="note.parts"
      :inline="placement === 'line'"
      data-testid="app-data-facts"
    />
    <c-note-line
      v-else-if="note.kind === 'status'"
      :inline="placement === 'line'"
      role="status"
      data-testid="app-data-status"
    >
      {{ note.text }}
    </c-note-line>
    <c-note-line
      v-else-if="note.kind === 'refusal'"
      strong
      :inline="placement === 'line'"
      role="alert"
      data-testid="app-data-refusal"
    >
      {{ note.text }}
    </c-note-line>
    <div
      v-else-if="note.kind === 'confirm'"
      class="c-app-note__confirm"
      data-app-confirm
      data-testid="app-data-ask"
    >
      <c-button
        class="c-app-note__button"
        compact
        :disabled="note.busy"
        data-testid="app-data-confirm"
        @click="emit('confirm')"
      >
        {{ note.open }}
      </c-button>
      <c-button
        class="c-app-note__button"
        compact
        quiet
        data-testid="app-data-cancel"
        @click="emit('cancel')"
      >
        {{ w().common.cancel }}
      </c-button>
      <span v-if="note.busy" class="c-app-note__fact" role="status" data-testid="app-data-busy">
        {{ busy }}
      </span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// on the label line: the field's `facts` slot places it and gives it the note look; it adds no box of its own
.c-app-note_line
  display: contents

// under the value, inside the row: the row (a flex column, 4 px gap) puts it 4 px below the value; the page's 12 px under it and its side inset
.c-app-note_below
  +page-padding
  padding-top: 0

.c-app-note__confirm
  +note-line
  flex-wrap: wrap
  gap: space(1) space(2)

// a narrow window keeps the labels whole and lets the fact drop to its own line
.c-app-note__button
  white-space: nowrap

.c-app-note__fact
  margin-left: space(2)
</style>
