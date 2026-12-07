<script setup lang="ts">
import { CFacts } from '../../../shared/ui/index.ts';

import type { NetworkNote } from '../network-view.ts';

/**
 * `<c-network-note :note="note" />` — the note of a group of the «Мережа» section on the group's label line,
 * one state at a time: short facts in the tertiary tone («Задано під час запуску | зараз 9240») or a refusal in the secondary
 * tone (`role="alert"`). With nothing to say it draws nothing and holds no room (ui-controls «Settings rows»). The parent
 * puts it on the label line (the field's `facts` slot, the switch's heading).
 */
defineProps<{
  note: NetworkNote;
}>();
</script>

<template>
  <span
    v-if="(note.kind === 'facts' && note.parts.length > 0) || note.kind === 'refusal'"
    class="c-network-note"
    :data-kind="note.kind"
  >
    <c-facts
      v-if="note.kind === 'facts'"
      class="c-network-note__line"
      :parts="note.parts"
      wrap
      data-testid="network-note-facts"
    />
    <span
      v-else
      class="c-network-note__line c-network-note__line_strong"
      role="alert"
      data-testid="network-refusal"
      >{{ note.text }}</span
    >
  </span>
</template>

<style lang="sass" scoped>
// the label line gives the size and the tone; a refusal reads a tone up
.c-network-note
  display: contents

.c-network-note__line_strong
  +tone(2)
</style>
